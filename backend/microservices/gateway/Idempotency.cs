// Repeated requests (SSOT 100), the same as the monolith's src/http/idempotency.ts: a POST or PUT sent again with the same
// Idempotency-Key gets the first answer, also when both arrive at once or reach different copies of the gateway. The key
// is claimed before any work is done. Kept here, so that no service needs a copy of it.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Npgsql;

namespace Gateway;

public sealed record KeptAnswer(int Status, string? Body, Dictionary<string, string> Headers);

/// <summary>Mine: do the work. Busy: another request is doing it now. Otherwise the answer it got.</summary>
public sealed record KeyClaim(bool Mine, KeptAnswer? Answer);

public interface IIdempotencyStore
{
    Task<KeyClaim> Claim(string key);
    Task Finish(string key, KeptAnswer answer);
    /// <summary>The work failed: the next request with this key does it again.</summary>
    Task Release(string key);
}

public sealed class MemoryIdempotencyStore : IIdempotencyStore
{
    internal static readonly TimeSpan Day = TimeSpan.FromDays(1);
    /// <summary>Longer than any request takes; after a crash the key is free again.</summary>
    internal static readonly TimeSpan Lease = TimeSpan.FromMinutes(3);
    private readonly Dictionary<string, (DateTimeOffset Until, KeptAnswer? Answer)> rows = new(StringComparer.Ordinal);
    private readonly object gate = new();
    private DateTimeOffset lastSweep;

    public Task<KeyClaim> Claim(string key)
    {
        var now = DateTimeOffset.UtcNow;
        lock (gate)
        {
            if (now - lastSweep > TimeSpan.FromMinutes(1))
            {
                lastSweep = now;
                foreach (var old in rows.Where(r => r.Value.Until < now).Select(r => r.Key).ToList()) rows.Remove(old);
            }
            if (rows.TryGetValue(key, out var row) && row.Until >= now) return Task.FromResult(new KeyClaim(false, row.Answer));
            rows[key] = (now + Lease, null);
            return Task.FromResult(new KeyClaim(true, null));
        }
    }

    public Task Finish(string key, KeptAnswer answer)
    {
        lock (gate) rows[key] = (DateTimeOffset.UtcNow + Day, answer);
        return Task.CompletedTask;
    }

    public Task Release(string key)
    {
        lock (gate) rows.Remove(key);
        return Task.CompletedTask;
    }
}

/// <summary>
/// Keys shared by every copy of the gateway, in the audit database. Answers are sealed with the key itself, which is not
/// stored. If the database cannot be reached this copy's own memory is used, as for request limits.
/// </summary>
public sealed class PgIdempotencyStore(NpgsqlDataSource db, ILogger logger) : IIdempotencyStore
{
    private readonly MemoryIdempotencyStore local = new();
    private DateTimeOffset lastWarning, lastSweep = DateTimeOffset.UtcNow;

    public async Task Migrate()
    {
        await using var cmd = db.CreateCommand("""
            create table if not exists idempotency_keys (
              key_hash text primary key, claimed_until timestamptz not null, expires_at timestamptz not null, answer bytea);
            create index if not exists idempotency_keys_expires on idempotency_keys (expires_at);
            """);
        await cmd.ExecuteNonQueryAsync();
    }

    private static string Hash(string key) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"id|{key}")));
    private static byte[] Secret(string key) => SHA256.HashData(Encoding.UTF8.GetBytes($"answer|{key}"));

    internal static byte[] Seal(string key, KeptAnswer answer)
    {
        var text = JsonSerializer.SerializeToUtf8Bytes(answer);
        var sealedBytes = new byte[12 + 16 + text.Length];
        RandomNumberGenerator.Fill(sealedBytes.AsSpan(0, 12));
        using var aes = new AesGcm(Secret(key), 16);
        aes.Encrypt(sealedBytes.AsSpan(0, 12), text, sealedBytes.AsSpan(28), sealedBytes.AsSpan(12, 16));
        return sealedBytes;
    }

    internal static KeptAnswer Open(string key, byte[] sealedBytes)
    {
        var text = new byte[sealedBytes.Length - 28];
        using var aes = new AesGcm(Secret(key), 16);
        aes.Decrypt(sealedBytes.AsSpan(0, 12), sealedBytes.AsSpan(28), sealedBytes.AsSpan(12, 16), text);
        return JsonSerializer.Deserialize<KeptAnswer>(text)!;
    }

    public async Task<KeyClaim> Claim(string key)
    {
        try
        {
            // One statement decides: a new key, one whose request died, or one that has expired is ours.
            await using var mine = db.CreateCommand("""
                insert into idempotency_keys as k (key_hash, claimed_until, expires_at) values ($1, now() + $2, now() + $3)
                on conflict (key_hash) do update set claimed_until = excluded.claimed_until, expires_at = excluded.expires_at, answer = null
                where k.expires_at < now() or (k.answer is null and k.claimed_until < now())
                """);
            mine.Parameters.AddWithValue(Hash(key));
            mine.Parameters.AddWithValue(MemoryIdempotencyStore.Lease);
            mine.Parameters.AddWithValue(MemoryIdempotencyStore.Day);
            var claimed = await mine.ExecuteNonQueryAsync() > 0;
            await Sweep();
            if (claimed) return new KeyClaim(true, null);
            await using var read = db.CreateCommand("select answer from idempotency_keys where key_hash = $1");
            read.Parameters.AddWithValue(Hash(key));
            return new KeyClaim(false, await read.ExecuteScalarAsync() is byte[] kept ? Open(key, kept) : null);
        }
        catch (NpgsqlException e)
        {
            Warn(e);
            return await local.Claim(key);
        }
    }

    public async Task Finish(string key, KeptAnswer answer)
    {
        await local.Finish(key, answer);
        try
        {
            await using var cmd = db.CreateCommand("update idempotency_keys set answer = $2 where key_hash = $1");
            cmd.Parameters.AddWithValue(Hash(key));
            cmd.Parameters.AddWithValue(Seal(key, answer));
            await cmd.ExecuteNonQueryAsync();
            await local.Release(key);
        }
        catch (NpgsqlException e)
        {
            Warn(e);
        }
    }

    public async Task Release(string key)
    {
        await local.Release(key);
        try
        {
            await using var cmd = db.CreateCommand("delete from idempotency_keys where key_hash = $1 and answer is null");
            cmd.Parameters.AddWithValue(Hash(key));
            await cmd.ExecuteNonQueryAsync();
        }
        catch (NpgsqlException e)
        {
            Warn(e);
        }
    }

    /// <summary>At most every five minutes per copy.</summary>
    private async Task Sweep()
    {
        if (DateTimeOffset.UtcNow - lastSweep < TimeSpan.FromMinutes(5)) return;
        lastSweep = DateTimeOffset.UtcNow;
        await using var cmd = db.CreateCommand("delete from idempotency_keys where expires_at < now()");
        await cmd.ExecuteNonQueryAsync();
    }

    private void Warn(Exception e)
    {
        if (DateTimeOffset.UtcNow - lastWarning < TimeSpan.FromMinutes(1)) return;
        lastWarning = DateTimeOffset.UtcNow;
        logger.LogWarning(e, "shared idempotency keys unavailable; using this copy's memory");
    }
}

public static class Idempotency
{
    private static readonly string[] KeptHeaders = ["Content-Type", "ETag", "Location"];

    /// <summary>For requests with a key. Those without one (webhooks, signed uploads) carry their own proof and pass.</summary>
    public static IApplicationBuilder UseIdempotency(this IApplicationBuilder app, IIdempotencyStore store) =>
        app.Use(async (HttpContext ctx, RequestDelegate next) =>
        {
            var sent = ctx.Request.Headers["Idempotency-Key"].ToString();
            if (sent.Length == 0 || !(HttpMethods.IsPost(ctx.Request.Method) || HttpMethods.IsPut(ctx.Request.Method))) { await next(ctx); return; }
            var actor = ctx.Request.Headers["X-Actor-Id"].ToString();
            var key = $"{actor}:{ctx.Request.Method}:{ctx.Request.Path}{ctx.Request.QueryString}:{sent}";

            var claim = await store.Claim(key);
            for (var until = DateTimeOffset.UtcNow.AddSeconds(10); claim is { Mine: false, Answer: null } && DateTimeOffset.UtcNow < until;)
            {
                await Task.Delay(150, ctx.RequestAborted);
                claim = await store.Claim(key);
            }
            if (claim is { Mine: false, Answer: null })
            {
                ctx.Response.Headers.RetryAfter = "5";
                await Results.Problem(statusCode: 503, title: "This request is still being handled", detail: "Try again in a moment.",
                    type: "https://docs.property-intelligence.local/problems/still-working").ExecuteAsync(ctx);
                return;
            }
            if (claim.Answer is { } kept)
            {
                foreach (var (name, value) in kept.Headers) ctx.Response.Headers[name] = value;
                ctx.Response.Headers["Idempotent-Replay"] = "true";
                ctx.Response.StatusCode = kept.Status;
                if (kept.Body is not null) await ctx.Response.WriteAsync(kept.Body);
                return;
            }

            var real = ctx.Response.Body;
            using var buffer = new MemoryStream();
            ctx.Response.Body = buffer;
            var finished = false;
            try
            {
                await next(ctx);
                var json = (ctx.Response.ContentType ?? "").Contains("json", StringComparison.OrdinalIgnoreCase);
                // Kept before it is sent, so a caller that repeats the request at once finds it. A file or a failure is not kept.
                if (ctx.Response.StatusCode < 500 && (json || ctx.Response.StatusCode == 204))
                {
                    var headers = KeptHeaders.Where(h => !string.IsNullOrEmpty(ctx.Response.Headers[h])).ToDictionary(h => h, h => ctx.Response.Headers[h].ToString());
                    await store.Finish(key, new KeptAnswer(ctx.Response.StatusCode, json ? Encoding.UTF8.GetString(buffer.ToArray()) : null, headers));
                    finished = true;
                }
            }
            finally
            {
                if (!finished) await store.Release(key);
                ctx.Response.Body = real;
            }
            buffer.Position = 0;
            if (buffer.Length > 0) await buffer.CopyToAsync(real, ctx.RequestAborted);
        });
}
