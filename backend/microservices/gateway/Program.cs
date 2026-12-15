// API gateway / BFF (SSOT 41, 44, A.6): routing, correlation ids, rate limiting, request checks, identity.
// No business rules here. With AUTH_MODE=oidc the gateway verifies Keycloak tokens (ADR-004) and passes the caller to
// the services as X-Actor-* headers; anything the client sent in those headers is discarded first.
using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Gateway;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var authMode = config["AUTH_MODE"] ?? "dev-header";
string[] staffRoles = ["operations", "qa", "inspector_lead", "inspector", "platform_admin", "security_admin"];
string[] devRoles = [.. staffRoles, "customer", "system"];

builder.Services.AddReverseProxy().LoadFromConfig(config.GetSection("ReverseProxy"));

// Platform group (/v1/me, the audit log): served here once routes.json makes it live (gen-gateways writes Platform:Live).
// Until then the monolith serves them and records the writes itself, so the gateway does neither.
var platformLive = config.GetValue<bool>("Platform:Live");
var auditDb = config["AUDIT_DATABASE_URL"];
IAuditLog auditLog = string.IsNullOrWhiteSpace(auditDb) ? new MemoryAuditLog() : new PgAuditLog(NpgsqlDataSource.Create(auditDb));
builder.Services.AddProblemDetails();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 120, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

if (authMode == "oidc")
{
    var audience = config["OIDC_AUDIENCE"] ?? "pi-api";
    var internalUrl = config["OIDC_INTERNAL_URL"];
    var auth = builder.Services.AddAuthentication();
    foreach (var (scheme, key) in new[] { ("staff", "OIDC_STAFF_ISSUER"), ("customers", "OIDC_CUSTOMER_ISSUER") })
    {
        var issuer = config[key];
        if (string.IsNullOrWhiteSpace(issuer)) throw new InvalidOperationException($"AUTH_MODE=oidc needs {key}");
        auth.AddJwtBearer(scheme, o =>
        {
            // Browsers see the public issuer; the gateway may fetch keys over the internal network (Keycloak backchannel).
            var realm = issuer.TrimEnd('/').Split('/')[^1];
            o.MetadataAddress = string.IsNullOrWhiteSpace(internalUrl)
                ? $"{issuer.TrimEnd('/')}/.well-known/openid-configuration"
                : $"{internalUrl.TrimEnd('/')}/realms/{realm}/.well-known/openid-configuration";
            o.RequireHttpsMetadata = o.MetadataAddress.StartsWith("https://", StringComparison.Ordinal);
            o.MapInboundClaims = false;
            o.TokenValidationParameters = new TokenValidationParameters
            {
                ValidIssuer = issuer,
                ValidAudience = audience,
                ValidateIssuer = true,
                ValidateAudience = true,
                ValidateLifetime = true,
                ClockSkew = TimeSpan.FromSeconds(30),
                // Asymmetric signatures only (Keycloak RS256); HMAC and "none" are refused.
                ValidAlgorithms = [SecurityAlgorithms.RsaSha256, SecurityAlgorithms.RsaSsaPssSha256, SecurityAlgorithms.EcdsaSha256],
            };
        });
    }
}

var app = builder.Build();
app.UseRateLimiter();
if (platformLive)
{
    if (auditLog is PgAuditLog pg) await pg.Migrate();
    else app.Logger.LogWarning("AUDIT_DATABASE_URL is not set: the audit log is kept in memory and lost on restart");
}

// Correlation id on every request (SSOT 41).
app.Use(async (HttpContext ctx, RequestDelegate next) =>
{
    var incoming = ctx.Request.Headers["X-Correlation-Id"].ToString();
    // Only a plain token is kept: the id reaches logs and the audit log, so line breaks or markup would let a caller forge entries.
    var id = SafeCorrelationId().IsMatch(incoming) ? incoming : Guid.NewGuid().ToString();
    ctx.Request.Headers["X-Correlation-Id"] = id;
    ctx.Response.Headers["X-Correlation-Id"] = id;
    await next(ctx);
});

app.MapGet("/healthz", () => Results.Json(new { status = "ok" }));

// Operations authenticated by something other than a user token (contract: security: []):
// the Razorpay webhook (HMAC signature on the body), local-storage uploads (signed URL) and the public site settings.
var publicPaths = new Regex(@"^/v1/(payments/webhooks/[a-z]+|storage/objects/.+|site)$", RegexOptions.Compiled);

app.Use(async (HttpContext ctx, RequestDelegate next) =>
{
    var path = ctx.Request.Path.Value ?? "";
    if (!path.StartsWith("/v1/", StringComparison.Ordinal)) { await next(ctx); return; }

    foreach (var h in new[] { "X-Actor-Role", "X-Actor-Id", "X-Actor-Name", "X-Actor-Email" })
    {
        if (authMode == "oidc") ctx.Request.Headers.Remove(h);
    }
    if (publicPaths.IsMatch(path)) { await next(ctx); return; }

    if (authMode == "dev-header")
    {
        var role = ctx.Request.Headers["X-Actor-Role"].ToString();
        if (string.IsNullOrEmpty(role)) role = "customer";
        if (role.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).Any(r => !devRoles.Contains(r)))
        {
            await Results.Problem(statusCode: 401, title: "Unknown role").ExecuteAsync(ctx);
            return;
        }
        ctx.Request.Headers["X-Actor-Role"] = role;
        if (string.IsNullOrEmpty(ctx.Request.Headers["X-Actor-Id"].ToString())) ctx.Request.Headers["X-Actor-Id"] = $"dev-{role}";
    }
    else if (authMode == "oidc")
    {
        if (!ctx.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            await Results.Problem(statusCode: 401, title: "Sign in required").ExecuteAsync(ctx);
            return;
        }
        var staff = await ctx.AuthenticateAsync("staff");
        var result = staff.Succeeded ? staff : await ctx.AuthenticateAsync("customers");
        if (!result.Succeeded || result.Principal is null)
        {
            await Results.Problem(statusCode: 401, title: "Invalid or expired token").ExecuteAsync(ctx);
            return;
        }
        var p = result.Principal;
        // Staff realm: known realm roles only. Customer realm: always just "customer", whatever the token claims.
        var roles = staff.Succeeded ? RealmRoles(p).Intersect(staffRoles).ToArray() : ["customer"];
        if (roles.Length == 0)
        {
            await Results.Problem(statusCode: 403, title: "No platform role on this account").ExecuteAsync(ctx);
            return;
        }
        ctx.Request.Headers["X-Actor-Role"] = string.Join(',', roles);
        ctx.Request.Headers["X-Actor-Id"] = p.FindFirstValue("sub") ?? "";
        ctx.Request.Headers["X-Actor-Name"] = p.FindFirstValue("name") ?? p.FindFirstValue("preferred_username") ?? "";
        var email = p.FindFirstValue("email");
        if (!string.IsNullOrEmpty(email)) ctx.Request.Headers["X-Actor-Email"] = email;
    }
    else
    {
        await Results.Problem(statusCode: 503, title: $"Unknown AUTH_MODE {authMode}").ExecuteAsync(ctx);
        return;
    }

    if ((HttpMethods.IsPost(ctx.Request.Method) || HttpMethods.IsPut(ctx.Request.Method))
        && string.IsNullOrEmpty(ctx.Request.Headers["Idempotency-Key"].ToString()))
    {
        await Results.Problem(statusCode: 400, title: "Idempotency-Key header is required").ExecuteAsync(ctx);
        return;
    }
    await next(ctx);
});

if (platformLive)
{
    app.UseAuditLog(auditLog, app.Logger);

    // Who am I (SSOT 140.8): the caller and their permissions, from the same table as every app.
    app.MapGet("/v1/me", (HttpContext ctx) =>
    {
        var roles = ActorRoles(ctx);
        return Results.Json(new { id = ctx.Request.Headers["X-Actor-Id"].ToString(), name = ctx.Request.Headers["X-Actor-Name"].ToString(), roles, permissions = Access.PermissionsFor(roles) });
    });

    app.MapGet("/v1/admin/audit", async (HttpContext ctx) =>
    {
        if (!Access.Can(ActorRoles(ctx), "audit.view")) return Forbidden("audit.view");
        return Results.Json(await auditLog.Query(AuditQuery.Parse(k => ctx.Request.Query[k].FirstOrDefault())));
    });

    // CSV export. Exports are themselves audited (SSOT 140.6): POST, so the recorder above writes it down.
    app.MapPost("/v1/admin/audit/export", async (HttpContext ctx) =>
    {
        if (!Access.Can(ActorRoles(ctx), "audit.export")) return Forbidden("audit.export");
        var body = new Dictionary<string, string>();
        using (var reader = new StreamReader(ctx.Request.Body))
        {
            var text = await reader.ReadToEndAsync();
            if (!string.IsNullOrWhiteSpace(text))
            {
                try
                {
                    using var doc = JsonDocument.Parse(text);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var p in doc.RootElement.EnumerateObject())
                        {
                            if (p.Value.ValueKind == JsonValueKind.String) body[p.Name] = p.Value.GetString() ?? "";
                            else if (p.Value.ValueKind == JsonValueKind.Number) body[p.Name] = p.Value.GetRawText();
                        }
                    }
                }
                catch (JsonException)
                {
                    return Results.Problem(statusCode: 400, title: "The body must be JSON");
                }
            }
        }
        var query = AuditQuery.Parse(k => body.TryGetValue(k, out var v) ? v : null);
        var rows = await auditLog.Query(query);
        var lines = new List<string[]> { new[] { "Time", "Actor", "Action", "Entity", "Entity id", "Correlation id" } };
        lines.AddRange(rows.Select(r => new[] { r.At, r.ActorName, r.Action, r.EntityType, r.EntityId, r.CorrelationId ?? "" }));
        Audit.Describe(ctx, new AuditDetail($"Audit log exported ({rows.Count} rows)", "audit", "export", null, JsonSerializer.SerializeToElement(query, WebJson)));
        ctx.Response.Headers.ContentDisposition = "attachment; filename=\"audit-log.csv\"";
        return Results.Text(string.Join("\r\n", lines.Select(l => string.Join(",", l.Select(Audit.CsvCell)))) + "\r\n", "text/csv; charset=utf-8");
    });
}

app.MapReverseProxy();
app.Run();

static string[] ActorRoles(HttpContext ctx) =>
    ctx.Request.Headers["X-Actor-Role"].ToString().Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);

static IResult Forbidden(string permission) => Results.Problem(statusCode: 403, title: "Not allowed for this role", detail: $"Needs {permission}.",
    type: "https://docs.property-intelligence.local/problems/forbidden");

static IEnumerable<string> RealmRoles(ClaimsPrincipal p)
{
    var raw = p.FindFirstValue("realm_access");
    if (string.IsNullOrEmpty(raw)) return [];
    try
    {
        using var doc = JsonDocument.Parse(raw);
        return doc.RootElement.TryGetProperty("roles", out var r) && r.ValueKind == JsonValueKind.Array
            ? r.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToArray()
            : [];
    }
    catch (JsonException)
    {
        return [];
    }
}

public partial class Program
{
    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    [GeneratedRegex("^[A-Za-z0-9._-]{1,64}$")]
    private static partial Regex SafeCorrelationId();
}
