// API gateway / BFF (SSOT 41, 44, A.6): routing, correlation ids, rate limiting, request checks.
// No business rules here. Authentication is a placeholder until an identity provider is chosen.
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddReverseProxy().LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));
builder.Services.AddProblemDetails();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 120, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

var app = builder.Build();
var authMode = app.Configuration["AUTH_MODE"] ?? "dev-header";
string[] roles = ["customer", "inspector", "operations", "qa", "inspector_lead", "platform_admin", "security_admin", "system"];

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

// Request checks before proxying: actor identity (dev placeholder) and idempotency keys (SSOT 100).
app.Use(async (HttpContext ctx, RequestDelegate next) =>
{
    if (!ctx.Request.Path.StartsWithSegments("/v1")) { await next(ctx); return; }

    if (authMode == "dev-header")
    {
        var role = ctx.Request.Headers["X-Actor-Role"].ToString();
        if (string.IsNullOrEmpty(role)) role = "customer";
        if (role.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).Any(r => !roles.Contains(r)))
        {
            await Results.Problem(statusCode: 401, title: "Unknown role").ExecuteAsync(ctx);
            return;
        }
        ctx.Request.Headers["X-Actor-Role"] = role;
        if (string.IsNullOrEmpty(ctx.Request.Headers["X-Actor-Id"].ToString())) ctx.Request.Headers["X-Actor-Id"] = $"dev-{role}";
    }
    else
    {
        // TODO(identity): validate the OIDC/JWT bearer token and set X-Actor-Id / X-Actor-Role from its claims.
        await Results.Problem(statusCode: 503, title: "Authentication is not configured").ExecuteAsync(ctx);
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
