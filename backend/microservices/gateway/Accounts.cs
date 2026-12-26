// Unused accounts (account-service, packages/domain/src/accounts.ts). Only the gateway sees every request, so it says who used
// their account, once a day each. It never holds up or fails a request: what is not told today is told tomorrow.
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Gateway;

public sealed class AccountVisits(HttpClient http, string address, string token, ILogger logger, TimeProvider time)
{
    private const int Most = 50_000;
    private readonly ConcurrentDictionary<string, string> _told = new();

    /// <summary>The message for account-service, or null when this person was already named today or has no account.</summary>
    public object? Due(string id, string name, string email, string[] roles)
    {
        if (id.Length == 0 || roles.Length == 0 || roles.Contains("system")) return null;
        var kind = roles.Contains("customer") ? "customer" : roles.Contains("vendor") ? "vendor" : "staff";
        var day = time.GetUtcNow().ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        var key = $"{kind}:{id}";
        if (_told.TryGetValue(key, out var told) && told == day) return null;
        if (_told.Count > Most) _told.Clear();
        _told[key] = day;
        return new { id, name = name.Length > 0 ? name : id, email = email.Length > 0 ? email : null, roles };
    }

    public void Seen(HttpContext ctx)
    {
        var h = ctx.Request.Headers;
        var roles = h["X-Actor-Role"].ToString().Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
        if (Due(h["X-Actor-Id"].ToString(), h["X-Actor-Name"].ToString(), h["X-Actor-Email"].ToString(), roles) is { } visit) _ = Tell(visit);
    }

    private async Task Tell(object visit)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"{address}/internal/visits") { Content = JsonContent.Create(visit) };
            request.Headers.Add("X-Internal-Token", token);
            using var answer = await http.SendAsync(request);
            if (!answer.IsSuccessStatusCode) logger.LogWarning("account-service answered {Status} to a visit", (int)answer.StatusCode);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            logger.LogWarning("account-service was not told of a visit");
        }
    }
}

/// <summary>An audit entry from a service that did something by itself, with nobody signed in.</summary>
public static class InternalAudit
{
    public static bool TokenFits(string given, string? expected) =>
        !string.IsNullOrEmpty(expected) && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(expected));

    /// <summary>The entry as sent, or null when it is not one. Its writer is always the platform, never a person.</summary>
    public static AuditRecord? Read(JsonElement body)
    {
        if (body.ValueKind != JsonValueKind.Object) return null;
        string? Str(string name) => body.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        JsonElement? Json(string name) => body.TryGetProperty(name, out var v) && v.ValueKind != JsonValueKind.Null ? v.Clone() : null;
        var at = AuditQuery.Iso(Str("at"));
        if (!Guid.TryParse(Str("id"), out var id) || at is null || Str("action") is not { Length: > 0 } action || Str("entityType") is not { Length: > 0 } type || Str("entityId") is not { Length: > 0 } entity) return null;
        return new AuditRecord(id.ToString(), at, "system", "Automatic", action, type, entity, Json("before"), Json("after"), Str("correlationId"));
    }
}
