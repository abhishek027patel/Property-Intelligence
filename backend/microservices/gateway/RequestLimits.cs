// Request limits (SSOT 57), the same as the monolith's src/http/rate-limit.ts and the same table (RateLimits.cs,
// generated from packages/domain/src/rate-limits.json): per client address before sign-in, per account after it.
// Over a limit: 429 with Retry-After. Counters are shared by every copy in Redis (REDIS_URL, ADR-007), else in memory.
using System.Net;
using Microsoft.AspNetCore.HttpOverrides;
using StackExchange.Redis;

namespace Gateway;

public sealed class FixedWindowCounter
{
    private readonly Dictionary<string, (int Count, long ResetAt)> buckets = new(StringComparer.Ordinal);
    private readonly object gate = new();

    /// <summary>Counts one request; returns the seconds to wait when over the limit, or 0.</summary>
    public int Hit(string key, int limit, int windowSeconds, long nowMs)
    {
        lock (gate)
        {
            if (buckets.Count > 50_000)
            {
                foreach (var k in buckets.Where(b => b.Value.ResetAt <= nowMs).Select(b => b.Key).ToList()) buckets.Remove(k);
            }
            if (!buckets.TryGetValue(key, out var b) || b.ResetAt <= nowMs)
            {
                buckets[key] = (1, nowMs + windowSeconds * 1000L);
                return 0;
            }
            if (b.Count >= limit) return (int)Math.Max(1, Math.Ceiling((b.ResetAt - nowMs) / 1000.0));
            buckets[key] = (b.Count + 1, b.ResetAt);
            return 0;
        }
    }
}

public interface IRequestCounter
{
    /// <summary>Counts one request; returns the seconds to wait when over the limit, or 0.</summary>
    Task<int> HitAsync(string key, int limit, int windowSeconds);
}

/// <summary>For one copy of the gateway.</summary>
public sealed class OwnCounter : IRequestCounter
{
    private readonly FixedWindowCounter counter = new();

    public Task<int> HitAsync(string key, int limit, int windowSeconds) => Task.FromResult(counter.Hit(key, limit, windowSeconds, Environment.TickCount64));
}

/// <summary>
/// The same counters as the monolith's RedisRateLimitStore: a key per window that ends by itself. When Redis does not
/// answer, this copy counts by itself (never no limit), and says so once a minute at most.
/// </summary>
public sealed class RedisCounter(IConnectionMultiplexer redis, ILogger logger) : IRequestCounter
{
    private static readonly TimeSpan Patience = TimeSpan.FromMilliseconds(500);
    private readonly OwnCounter own = new();
    private long lastWarning = long.MinValue;

    public async Task<int> HitAsync(string key, int limit, int windowSeconds)
    {
        if (!redis.IsConnected) return await Alone(key, limit, windowSeconds, "not connected");
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var window = windowSeconds * 1000L;
        var start = now / window * window;
        try
        {
            var database = redis.GetDatabase();
            RedisKey place = $"pi:limit:{key}:{start}";
            // Sent together, so that a counter never stays without its end.
            var counted = database.StringIncrementAsync(place);
            var ends = database.KeyExpireAsync(place, TimeSpan.FromMilliseconds(window));
            await Task.WhenAll(counted, ends).WaitAsync(Patience);
            var count = await counted;
            return count > limit ? (int)Math.Max(1, Math.Ceiling((start + window - now) / 1000.0)) : 0;
        }
        catch (Exception e) when (e is RedisException or TimeoutException)
        {
            return await Alone(key, limit, windowSeconds, e.Message);
        }
    }

    private Task<int> Alone(string key, int limit, int windowSeconds, string why)
    {
        var now = Environment.TickCount64;
        var last = Interlocked.Read(ref lastWarning);
        if ((last == long.MinValue || now - last > 60_000) && Interlocked.CompareExchange(ref lastWarning, now, last) == last)
            logger.LogWarning("Shared request limits unavailable; this copy counts by itself ({Why})", why);
        return own.HitAsync(key, limit, windowSeconds);
    }

    /// <summary>The settings in a redis:// or rediss:// (encrypted) address, which this library does not read itself.</summary>
    public static ConfigurationOptions Options(string url)
    {
        var address = new Uri(url);
        var signIn = address.UserInfo.Split(':', 2);
        var options = new ConfigurationOptions
        {
            // The gateway starts and works without Redis; the library goes on trying.
            AbortOnConnectFail = false,
            ConnectTimeout = 2000,
            AsyncTimeout = 500,
            TieBreaker = "",
            ConfigurationChannel = "",
            Ssl = address.Scheme == "rediss",
            ClientName = "pi-gateway",
        };
        options.EndPoints.Add(address.Host, address.Port > 0 ? address.Port : 6379);
        if (signIn[0].Length > 0) options.User = Uri.UnescapeDataString(signIn[0]);
        if (signIn.Length > 1) options.Password = Uri.UnescapeDataString(signIn[1]);
        return options;
    }
}

public static class RequestLimits
{
    private static string Wait(int seconds) => seconds < 90 ? $"{seconds} second{(seconds == 1 ? "" : "s")}"
        : seconds < 5400 ? $"{(int)Math.Ceiling(seconds / 60.0)} minutes" : $"{(int)Math.Ceiling(seconds / 3600.0)} hours";

    /// <summary>The rules a request falls under (it must pass every one).</summary>
    public static IEnumerable<RateLimitRule> RulesFor(string method, string path, IQueryCollection query, string per) =>
        RateLimits.Rules.Where(r => r.Per == per && r.Methods.Contains(method) && r.Path.IsMatch(path)
            && (r.WhenQuery is null || !string.IsNullOrWhiteSpace(query[r.WhenQuery].ToString())));

    private static async Task<bool> Check(HttpContext ctx, IRequestCounter counter, string key, int limit, int window, string what)
    {
        var seconds = await counter.HitAsync(key, limit, window);
        if (seconds == 0) return true;
        ctx.Response.Headers.RetryAfter = seconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
        await Results.Problem(statusCode: 429, title: "Too many requests", detail: $"{what}: too many in a short time. Try again in {Wait(seconds)}.",
            type: "https://docs.property-intelligence.local/problems/rate-limited").ExecuteAsync(ctx);
        return false;
    }

    private static bool Limited(string path) => path.StartsWith("/v1/", StringComparison.Ordinal) && !path.StartsWith("/v1/payments/webhooks/", StringComparison.Ordinal);

    /// <summary>Before sign-in: by client address (the real one, through trusted proxies only). Webhooks and health checks are not limited.</summary>
    public static IApplicationBuilder UseAddressLimits(this IApplicationBuilder app, IRequestCounter counter) =>
        app.Use(async (HttpContext ctx, RequestDelegate next) =>
        {
            var path = ctx.Request.Path.Value ?? "";
            if (!Limited(path)) { await next(ctx); return; }
            var ip = ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";
            if (!await Check(ctx, counter, $"ip:{ip}", RateLimits.PerIpLimit, RateLimits.PerIpWindowSeconds, "Requests")) return;
            foreach (var rule in RulesFor(ctx.Request.Method, path, ctx.Request.Query, "ip"))
            {
                if (!await Check(ctx, counter, $"{rule.Name}:ip:{ip}", rule.Limit, rule.WindowSeconds, rule.Description)) return;
            }
            await next(ctx);
        });

    /// <summary>After sign-in: by account, so people behind one address (an office, a mobile network) do not share a limit.</summary>
    public static IApplicationBuilder UseAccountLimits(this IApplicationBuilder app, IRequestCounter counter, Func<string, bool> isPublic) =>
        app.Use(async (HttpContext ctx, RequestDelegate next) =>
        {
            var path = ctx.Request.Path.Value ?? "";
            var actor = ctx.Request.Headers["X-Actor-Id"].ToString();
            if (!Limited(path) || isPublic(path) || actor.Length == 0) { await next(ctx); return; }
            if (!await Check(ctx, counter, $"user:{actor}", RateLimits.PerUserLimit, RateLimits.PerUserWindowSeconds, "Requests")) return;
            foreach (var rule in RulesFor(ctx.Request.Method, path, ctx.Request.Query, "user"))
            {
                if (!await Check(ctx, counter, $"{rule.Name}:user:{actor}", rule.Limit, rule.WindowSeconds, rule.Description)) return;
            }
            await next(ctx);
        });

    /// <summary>The network's first address: 10.1.2.3/8 is written as often as 10.0.0.0/8, and .NET 10 accepts only the second.</summary>
    private static IPAddress FirstOf(IPAddress address, int length)
    {
        var bytes = address.GetAddressBytes();
        for (var i = 0; i < bytes.Length; i++)
        {
            var kept = Math.Clamp(length - (i * 8), 0, 8);
            bytes[i] = (byte)(bytes[i] & (0xFF << (8 - kept)));
        }
        return new IPAddress(bytes);
    }

    /// <summary>
    /// TRUSTED_PROXIES: comma-separated networks whose X-Forwarded-For is believed (by default loopback and the private
    /// networks an ingress runs in); "none" when the gateway faces the internet directly.
    /// </summary>
    public static void TrustProxies(ForwardedHeadersOptions options, string? setting)
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        options.ForwardLimit = null;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
        var value = string.IsNullOrWhiteSpace(setting) ? "127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,fc00::/7,fe80::/10" : setting.Trim();
        if (value == "none") return;
        foreach (var part in value.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            var slash = part.IndexOf('/', StringComparison.Ordinal);
            var address = IPAddress.Parse(slash < 0 ? part : part[..slash]);
            var length = slash < 0 ? (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork ? 32 : 128) : int.Parse(part[(slash + 1)..], System.Globalization.CultureInfo.InvariantCulture);
            options.KnownIPNetworks.Add(new System.Net.IPNetwork(FirstOf(address, length), length));
        }
    }
}
