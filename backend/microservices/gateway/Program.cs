// API gateway / BFF (SSOT 41, 44, A.6): routing, correlation ids, rate limiting, request checks, identity.
// No business rules here. With AUTH_MODE=oidc the gateway verifies Keycloak tokens (ADR-004) and passes the caller to
// the services as X-Actor-* headers; anything the client sent in those headers is discarded first.
using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var authMode = config["AUTH_MODE"] ?? "dev-header";
string[] staffRoles = ["operations", "qa", "inspector_lead", "inspector", "platform_admin", "security_admin"];
string[] devRoles = [.. staffRoles, "customer", "system"];

builder.Services.AddReverseProxy().LoadFromConfig(config.GetSection("ReverseProxy"));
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

// Correlation id on every request (SSOT 41).
app.Use(async (HttpContext ctx, RequestDelegate next) =>
{
    var incoming = ctx.Request.Headers["X-Correlation-Id"].ToString();
    var id = !string.IsNullOrEmpty(incoming) && incoming.Length <= 64 ? incoming : Guid.NewGuid().ToString();
    ctx.Request.Headers["X-Correlation-Id"] = id;
    ctx.Response.Headers["X-Correlation-Id"] = id;
    await next(ctx);
});

app.MapGet("/healthz", () => Results.Json(new { status = "ok" }));

// Operations authenticated by something other than a user token (contract: security: []):
// the Razorpay webhook (HMAC signature on the body) and local-storage uploads (signed URL).
var publicPaths = new Regex(@"^/v1/(payments/webhooks/[a-z]+|storage/objects/.+)$", RegexOptions.Compiled);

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

app.MapReverseProxy();
app.Run();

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
