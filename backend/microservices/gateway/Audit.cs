// Platform audit log (SSOT 57, 140.6), the same as the monolith's platform/audit.ts: every successful write — who,
// what, when, before/after. Append-only: there is no update or delete.
//
// The gateway sees every request with the verified caller, so it records each successful write itself. A service adds
// the detail (action, entity, before/after) with an X-Audit-Detail response header (base64url JSON), the way a monolith
// module calls auditDetail(); the gateway removes that header before the response leaves. Without it the record says
// "POST /path", as the monolith does for routes without detail.
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;

namespace Gateway;

public sealed record AuditRecord(
    string Id, string At, string ActorId, string ActorName, string Action, string EntityType, string EntityId,
    JsonElement? Before, JsonElement? After, string? CorrelationId);

public sealed record AuditDetail(string Action, string EntityType, string EntityId, JsonElement? Before, JsonElement? After,
    string? ActorId = null, string? ActorName = null);

public sealed record AuditQuery(string? ActorId, string? EntityType, string? EntityId, string? Text, string? From, string? To, int Limit)
{
    /// <summary>auditQuery in the monolith's admin module: strings up to 200 characters, limit 1–5000 (500 by default).</summary>
    public static AuditQuery Parse(Func<string, string?> get)
    {
        string? S(string k) => get(k) is { Length: > 0 and <= 200 } v ? v : null;
        var limit = int.TryParse(S("limit"), out var n) ? Math.Clamp(n, 1, 5000) : 500;
        return new AuditQuery(S("actorId"), S("entityType"), S("entityId"), S("q"), Iso(S("from")), Iso(S("to")), limit);
    }

    /// <summary>A time in the one UTC form records use (JavaScript's toISOString), or null when it is not a time.</summary>
    public static string? Iso(string? value) =>
        value is not null && DateTimeOffset.TryParse(value, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeUniversal, out var t) ? Audit.Format(t) : null;
}

public interface IAuditLog
{
    Task Append(AuditRecord record);
    Task<IReadOnlyList<AuditRecord>> Query(AuditQuery query);
    string Kind { get; }
}

public static class Audit
{
    public const string DetailHeader = "X-Audit-Detail";
    private const string DetailItem = "audit-detail";

    public static string Format(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>For the gateway's own writes (the audit export): the detail of this request.</summary>
    public static void Describe(HttpContext ctx, AuditDetail detail) => ctx.Items[DetailItem] = detail;

    public static bool Matches(AuditRecord r, AuditQuery q)
    {
        var text = q.Text?.ToLowerInvariant();
        return (q.ActorId is null || r.ActorId == q.ActorId)
            && (q.EntityType is null || r.EntityType == q.EntityType)
            && (q.EntityId is null || r.EntityId == q.EntityId)
            && (q.From is null || string.CompareOrdinal(r.At, q.From) >= 0)
            && (q.To is null || string.CompareOrdinal(r.At, q.To) <= 0)
            && (text is null || $"{r.Action} {r.EntityId} {r.ActorName}".ToLowerInvariant().Contains(text, StringComparison.Ordinal));
    }

    /// <summary>A CSV cell that spreadsheets will not run as a formula (csvCell in the monolith).</summary>
    public static string CsvCell(string value)
    {
        var safe = Regex.IsMatch(value, "^[=+\\-@\\t\\r]") ? $"'{value}" : value;
        return $"\"{safe.Replace("\"", "\"\"", StringComparison.Ordinal)}\"";
    }

    public static AuditDetail? DecodeDetail(string header)
    {
        try
        {
            var padded = header.Replace('-', '+').Replace('_', '/');
            padded += new string('=', (4 - padded.Length % 4) % 4);
            using var doc = JsonDocument.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(padded)));
            var root = doc.RootElement;
            string? Str(string name) => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            JsonElement? Json(string name) => root.TryGetProperty(name, out var v) && v.ValueKind != JsonValueKind.Null ? v.Clone() : null;
            var action = Str("action");
            var entityType = Str("entityType");
            var entityId = Str("entityId");
            if (action is null || entityType is null || entityId is null) return null;
            return new AuditDetail(action, entityType, entityId, Json("before"), Json("after"), Str("actorId"), Str("actorName"));
        }
        catch (Exception e) when (e is FormatException or JsonException or ArgumentException)
        {
            return null;
        }
    }

    private static AuditRecord Record(HttpContext ctx, AuditDetail? detail)
    {
        var path = ctx.Request.Path.Value ?? "";
        var actorId = ctx.Request.Headers["X-Actor-Id"].ToString();
        var actorName = ctx.Request.Headers["X-Actor-Name"].ToString();
        return new AuditRecord(
            Guid.NewGuid().ToString(), Format(DateTimeOffset.UtcNow),
            actorId.Length > 0 ? actorId : detail?.ActorId ?? "anonymous", actorName.Length > 0 ? actorName : actorId.Length > 0 ? actorId : detail?.ActorName ?? "anonymous",
            detail?.Action ?? $"{ctx.Request.Method} {path}", detail?.EntityType ?? "request", detail?.EntityId ?? path,
            detail?.Before, detail?.After, ctx.Request.Headers["X-Correlation-Id"].ToString() is { Length: > 0 } c ? c : null);
    }

    /// <summary>Records every successful POST/PUT/PATCH/DELETE (the monolith's auditWrites), after the identity check.</summary>
    public static IApplicationBuilder UseAuditLog(this IApplicationBuilder app, IAuditLog log, ILogger logger) =>
        app.Use(async (HttpContext ctx, RequestDelegate next) =>
        {
            var method = ctx.Request.Method;
            var write = HttpMethods.IsPost(method) || HttpMethods.IsPut(method) || HttpMethods.IsPatch(method) || HttpMethods.IsDelete(method);
            AuditDetail? fromService = null;
            // Never let a service's detail reach the browser, whatever the request.
            void TakeDetail()
            {
                if (!ctx.Response.Headers.TryGetValue(DetailHeader, out var raw)) return;
                fromService = DecodeDetail(raw.ToString());
                ctx.Response.Headers.Remove(DetailHeader);
            }
            ctx.Response.OnStarting(async () =>
            {
                TakeDetail();
                // Staff looked at a customer's papers (auditRead in the monolith): written before anything is shown. When
                // it cannot be written this throws, and the caller gets an error instead of the papers.
                if (!write && fromService is not null && ctx.Response.StatusCode < 400) await log.Append(Record(ctx, fromService));
            });
            await next(ctx);
            if (write && !ctx.Response.HasStarted) TakeDetail(); // an answer without a body starts only after this
            if (!write || ctx.Response.StatusCode >= 400 || ctx.Response.Headers.ContainsKey("Idempotent-Replay")) return;
            var path = ctx.Request.Path.Value ?? "";
            if (!path.StartsWith("/v1/", StringComparison.Ordinal)) return;
            var detail = ctx.Items[DetailItem] as AuditDetail ?? fromService;
            // Signed uploads and the payment provider's calls have no signed-in person. They are written down when the
            // service says what happened and in whose name (the payment gateway), as in the monolith.
            if (detail is null && ctx.Request.Headers["X-Actor-Id"].ToString().Length == 0) return;
            var record = Record(ctx, detail);
            try
            {
                await log.Append(record);
            }
            catch (Exception e)
            {
                // The gateway only accepts plain correlation ids; line breaks are removed here as well, so a log line cannot be forged.
                var correlationId = record.CorrelationId?.Replace("\r", "", StringComparison.Ordinal).Replace("\n", "", StringComparison.Ordinal);
                logger.LogError(e, "audit append failed {CorrelationId}", correlationId);
            }
        });
}

/// <summary>For development and tests: lost on restart.</summary>
public sealed class MemoryAuditLog : IAuditLog
{
    private readonly List<AuditRecord> records = [];
    private readonly object gate = new();
    public string Kind => "memory";

    public Task Append(AuditRecord record)
    {
        lock (gate) records.Add(record);
        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<AuditRecord>> Query(AuditQuery query)
    {
        lock (gate)
        {
            IReadOnlyList<AuditRecord> found = records.Where(r => Audit.Matches(r, query))
                .OrderByDescending(r => r.At, StringComparer.Ordinal).Take(query.Limit).ToList();
            return Task.FromResult(found);
        }
    }
}

/// <summary>PostgreSQL (AUDIT_DATABASE_URL, an Npgsql connection string). The table is only ever inserted into.</summary>
public sealed class PgAuditLog(NpgsqlDataSource db) : IAuditLog
{
    public string Kind => "postgres";

    public async Task Migrate()
    {
        await using var cmd = db.CreateCommand("""
            create table if not exists audit_log (
              id uuid primary key, at timestamptz not null, actor_id text not null, actor_name text not null, action text not null,
              entity_type text not null, entity_id text not null, before jsonb, after jsonb, correlation_id text);
            create index if not exists audit_log_at on audit_log (at desc);
            """);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task Append(AuditRecord r)
    {
        await using var cmd = db.CreateCommand(
            "insert into audit_log (id, at, actor_id, actor_name, action, entity_type, entity_id, before, after, correlation_id) " +
            "values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10) on conflict do nothing");
        cmd.Parameters.AddWithValue(Guid.Parse(r.Id));
        cmd.Parameters.AddWithValue(DateTimeOffset.Parse(r.At, System.Globalization.CultureInfo.InvariantCulture));
        cmd.Parameters.AddWithValue(r.ActorId);
        cmd.Parameters.AddWithValue(r.ActorName);
        cmd.Parameters.AddWithValue(r.Action);
        cmd.Parameters.AddWithValue(r.EntityType);
        cmd.Parameters.AddWithValue(r.EntityId);
        cmd.Parameters.AddWithValue(r.Before is { } b ? b.GetRawText() : (object)DBNull.Value);
        cmd.Parameters.AddWithValue(r.After is { } a ? a.GetRawText() : (object)DBNull.Value);
        cmd.Parameters.AddWithValue(r.CorrelationId is { } c ? c : (object)DBNull.Value);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task<IReadOnlyList<AuditRecord>> Query(AuditQuery q)
    {
        var where = new List<string>();
        await using var cmd = db.CreateCommand();
        void Add(string sql, object value)
        {
            cmd.Parameters.AddWithValue(value);
            where.Add(sql.Replace("?", $"${cmd.Parameters.Count}", StringComparison.Ordinal));
        }
        if (q.ActorId is not null) Add("actor_id = ?", q.ActorId);
        if (q.EntityType is not null) Add("entity_type = ?", q.EntityType);
        if (q.EntityId is not null) Add("entity_id = ?", q.EntityId);
        if (q.From is not null) Add("at >= ?", DateTimeOffset.Parse(q.From, System.Globalization.CultureInfo.InvariantCulture));
        if (q.To is not null) Add("at <= ?", DateTimeOffset.Parse(q.To, System.Globalization.CultureInfo.InvariantCulture));
        if (q.Text is not null) Add("(action || ' ' || entity_id || ' ' || actor_name) ilike ?", $"%{Regex.Replace(q.Text, @"[%_\\]", m => $"\\{m.Value}")}%");
        cmd.Parameters.AddWithValue(q.Limit);
        cmd.CommandText = "select id, at, actor_id, actor_name, action, entity_type, entity_id, before::text, after::text, correlation_id from audit_log "
            + (where.Count > 0 ? $"where {string.Join(" and ", where)} " : "") + $"order by at desc limit ${cmd.Parameters.Count}";
        var rows = new List<AuditRecord>();
        await using var reader = await cmd.ExecuteReaderAsync();
        while (await reader.ReadAsync())
        {
            JsonElement? Json(int i) => reader.IsDBNull(i) ? null : JsonDocument.Parse(reader.GetString(i)).RootElement.Clone();
            rows.Add(new AuditRecord(
                reader.GetGuid(0).ToString(), Audit.Format(reader.GetFieldValue<DateTimeOffset>(1)), reader.GetString(2), reader.GetString(3),
                reader.GetString(4), reader.GetString(5), reader.GetString(6), Json(7), Json(8), reader.IsDBNull(9) ? null : reader.GetString(9)));
        }
        return rows;
    }
}
