// API gateway / BFF (SSOT 41, 44, A.6): routing, correlation ids, rate limiting, request checks, identity.
// No business rules here. With AUTH_MODE=oidc the gateway verifies Keycloak tokens (ADR-004) and passes the caller to
// the services as X-Actor-* headers; anything the client sent in those headers is discarded first.
using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Gateway;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using Yarp.ReverseProxy.Health;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var authMode = config["AUTH_MODE"] ?? "dev-header";
string[] devRoles = [.. Access.StaffRoles, "customer", "vendor", "system"];

// Circuit breaker (SSOT 74; settings per service in appsettings.json, written by gen-gateways): ten requests within a
// minute, half of them without an answer, and the service is not asked for 30 seconds.
builder.Services.AddReverseProxy().LoadFromConfig(config.GetSection("ReverseProxy"))
    .ConfigureHttpClient((_, handler) => handler.ConnectTimeout = TimeSpan.FromSeconds(5));
builder.Services.Configure<TransportFailureRateHealthPolicyOptions>(o =>
{
    o.DetectionWindowSize = TimeSpan.FromSeconds(60);
    o.MinimalTotalCountThreshold = 10;
    o.DefaultFailureRateLimit = 0.5;
});

// Platform group (/v1/me, the audit log): served here once routes.json makes it live (gen-gateways writes Platform:Live).
// Until then the monolith serves them and records the writes itself, so the gateway does neither.
var platformLive = config.GetValue<bool>("Platform:Live");
var auditDb = config["AUDIT_DATABASE_URL"];
var platformDb = string.IsNullOrWhiteSpace(auditDb) ? null : NpgsqlDataSource.Create(PoolOf(auditDb));
IAuditLog auditLog = platformDb is null ? new MemoryAuditLog() : new PgAuditLog(platformDb);

// Staff accounts (Admin · Staff): Keycloak's admin API with the pi-staff-admin client; not connected without its secret
// (STAFF_ADMIN_CLIENT_SECRET, copied from Keycloak; never in the repository). The same settings as the monolith.
// From the staff issuer (…/realms/pi-staff), unless set explicitly.
var staffIssuerUrl = (config["OIDC_STAFF_ISSUER"] ?? "").TrimEnd('/');
var realmsAt = staffIssuerUrl.LastIndexOf("/realms/", StringComparison.Ordinal);
var staffIssuerBase = realmsAt > 0 ? staffIssuerUrl[..realmsAt] : null;
var staffIssuerRealm = realmsAt > 0 ? staffIssuerUrl[(realmsAt + "/realms/".Length)..] : null;
var staffAdminUrl = (config["STAFF_ADMIN_KEYCLOAK_URL"] ?? config["OIDC_INTERNAL_URL"] ?? staffIssuerBase)?.TrimEnd('/');
var staffAdminSecret = config["STAFF_ADMIN_CLIENT_SECRET"];
builder.Services.AddHttpClient("keycloak-admin", c => c.Timeout = TimeSpan.FromSeconds(10));
builder.Services.AddSingleton<IStaffDirectory>(sp => !string.IsNullOrWhiteSpace(staffAdminUrl) && !string.IsNullOrWhiteSpace(staffAdminSecret)
    ? new KeycloakStaffDirectory(sp.GetRequiredService<IHttpClientFactory>().CreateClient("keycloak-admin"), staffAdminUrl,
        config["STAFF_ADMIN_REALM"] ?? (string.IsNullOrEmpty(staffIssuerRealm) ? "pi-staff" : staffIssuerRealm), config["STAFF_ADMIN_CLIENT_ID"] ?? "pi-staff-admin", staffAdminSecret)
    : new NotConfiguredStaffDirectory());
// Every problem the gateway writes itself has the same fields as the services' and the monolith's.
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = c =>
{
    c.ProblemDetails.Extensions.Remove("traceId");
    c.ProblemDetails.Extensions["correlationId"] = c.HttpContext.Request.Headers["X-Correlation-Id"].ToString();
});
// The real client address from X-Forwarded-For, believed only from trusted proxies (RequestLimits.TrustProxies).
builder.Services.Configure<Microsoft.AspNetCore.Builder.ForwardedHeadersOptions>(o => RequestLimits.TrustProxies(o, config["TRUSTED_PROXIES"]));

if (authMode == "oidc")
{
    var audience = config["OIDC_AUDIENCE"] ?? "pi-api";
    var auth = builder.Services.AddAuthentication();
    foreach (var (scheme, key) in new[] { ("staff", "OIDC_STAFF_ISSUER"), ("customers", "OIDC_CUSTOMER_ISSUER"), ("partners", "OIDC_PARTNER_ISSUER") })
    {
        var issuer = config[key];
        // Vendors sign in with their own Keycloak; a platform without them runs without it.
        if (string.IsNullOrWhiteSpace(issuer) && scheme == "partners") continue;
        if (string.IsNullOrWhiteSpace(issuer)) throw new InvalidOperationException($"AUTH_MODE=oidc needs {key}");
        // Each audience may have its own Keycloak (ADR-005), as in the monolith: OIDC_PARTNER_INTERNAL_URL and so on.
        var internalUrl = config[key.Replace("_ISSUER", "_INTERNAL_URL")] is { Length: > 0 } own ? own : config["OIDC_INTERNAL_URL"];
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
app.UseForwardedHeaders();
IIdempotencyStore idempotency = platformDb is null ? new MemoryIdempotencyStore() : new PgIdempotencyStore(platformDb, app.Logger);
if (platformLive)
{
    if (idempotency is PgIdempotencyStore keys) await keys.Migrate();
    if (auditLog is PgAuditLog pg) await pg.Migrate();
    else app.Logger.LogWarning("AUDIT_DATABASE_URL is not set: the audit log is kept in memory and lost on restart");
}

// The same security headers as the monolith (http/middleware.ts); an answer may set its own Cache-Control.
app.Use(async (HttpContext ctx, RequestDelegate next) =>
{
    ctx.Response.OnStarting(() =>
    {
        var h = ctx.Response.Headers;
        h.ContentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
        h.StrictTransportSecurity = "max-age=63072000; includeSubDomains";
        h.XContentTypeOptions = "nosniff";
        h.XFrameOptions = "DENY";
        h["Referrer-Policy"] = "no-referrer";
        h["Cross-Origin-Resource-Policy"] = "same-site";
        if (string.IsNullOrEmpty(h.CacheControl)) h.CacheControl = "no-store";
        return Task.CompletedTask;
    });
    await next(ctx);
});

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
var limited = config["RATE_LIMITS"] != "off"; // off only for tests: people stay limited in every environment
var redisUrl = config["REDIS_URL"];
IRequestCounter requestCounter = string.IsNullOrWhiteSpace(redisUrl) ? new OwnCounter()
    : new RedisCounter(await StackExchange.Redis.ConnectionMultiplexer.ConnectAsync(RedisCounter.Options(redisUrl)), app.Logger);
if (limited) app.UseAddressLimits(requestCounter);

app.MapGet("/healthz", () => Results.Json(new { status = "ok" }));

// Unused accounts: who used theirs (Accounts.cs). Off like the rest of it, unless ACCOUNT_LIFECYCLE_ENABLED=true.
var internalToken = config["INTERNAL_TOKEN"];
var accountsUrl = config["ReverseProxy:Clusters:accounts:Destinations:d1:Address"]?.TrimEnd('/');
var visits = config["ACCOUNT_LIFECYCLE_ENABLED"] == "true" && !string.IsNullOrEmpty(accountsUrl) && !string.IsNullOrEmpty(internalToken)
    ? new AccountVisits(new HttpClient { Timeout = TimeSpan.FromSeconds(5) }, accountsUrl, internalToken, app.Logger, TimeProvider.System)
    : null;

// What a service did by itself, for the audit log. Only on INTERNAL_PORT, which is never published; the token is the second lock.
var internalPort = config.GetValue<int?>("INTERNAL_PORT");
if (platformLive && internalPort is not null)
{
    app.MapPost("/internal/audit", async (HttpContext ctx, JsonElement body) =>
    {
        if (ctx.Connection.LocalPort != internalPort) return Results.NotFound();
        if (!InternalAudit.TokenFits(ctx.Request.Headers["X-Internal-Token"].ToString(), internalToken)) return Results.Problem(statusCode: 403, title: "Internal calls only", type: Problems + "forbidden");
        if (InternalAudit.Read(body) is not { } entry) return Results.Problem(statusCode: 400, title: "Not an audit entry", type: Problems + "validation");
        await auditLog.Append(entry);
        return Results.Json(new { recorded = true });
    });
}

// Operations without a user token (contract: security: []; scripts/parity.mjs compares the two): the Razorpay webhook (HMAC
// signature on the body), local-storage uploads (signed URL), shared Passport links (the secret in the address), the image
// worker (its own token), and what everyone may read or report: site settings, app versions, page errors.
var publicPaths = new Regex(@"^/v1/(payments/webhooks/[a-z]+|storage/objects/.+|shared/passport/[^/]+|render-jobs/.+|client-errors|app-config|site)$", RegexOptions.Compiled);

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
            await Results.Problem(statusCode: 401, title: "Unknown role", type: Problems + "unauthenticated").ExecuteAsync(ctx);
            return;
        }
        ctx.Request.Headers["X-Actor-Role"] = role;
        if (string.IsNullOrEmpty(ctx.Request.Headers["X-Actor-Id"].ToString())) ctx.Request.Headers["X-Actor-Id"] = $"dev-{role}";
    }
    else if (authMode == "oidc")
    {
        if (!ctx.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            await Results.Problem(statusCode: 401, title: "Sign in required", type: Problems + "unauthenticated").ExecuteAsync(ctx);
            return;
        }
        var staff = await ctx.AuthenticateAsync("staff");
        var result = staff.Succeeded ? staff : await ctx.AuthenticateAsync("customers");
        var ownRole = "customer";
        if (!result.Succeeded && !string.IsNullOrWhiteSpace(config["OIDC_PARTNER_ISSUER"]))
        {
            result = await ctx.AuthenticateAsync("partners");
            ownRole = "vendor";
        }
        if (!result.Succeeded || result.Principal is null)
        {
            await Results.Problem(statusCode: 401, title: "Invalid or expired token", type: Problems + "unauthenticated").ExecuteAsync(ctx);
            return;
        }
        var p = result.Principal;
        // Staff realm: known realm roles only. The other realms: always just their own role, whatever the token claims.
        var roles = staff.Succeeded ? RealmRoles(p).Intersect(Access.StaffRoles).ToArray() : [ownRole];
        if (roles.Length == 0)
        {
            await Results.Problem(statusCode: 403, title: "No platform role on this account", type: Problems + "forbidden").ExecuteAsync(ctx);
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
    visits?.Seen(ctx);

    if ((HttpMethods.IsPost(ctx.Request.Method) || HttpMethods.IsPut(ctx.Request.Method))
        && string.IsNullOrEmpty(ctx.Request.Headers["Idempotency-Key"].ToString()))
    {
        await Results.Problem(statusCode: 400, title: "Idempotency-Key header is required", type: Problems + "idempotency-key-required").ExecuteAsync(ctx);
        return;
    }
    await next(ctx);
});
if (limited) app.UseAccountLimits(requestCounter, publicPaths.IsMatch);

if (platformLive)
{
    app.UseAuditLog(auditLog, app.Logger);
    app.UseIdempotency(idempotency);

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

if (platformLive)
{
    // Admin · Staff (SSOT 140.4 "users, invitations, roles"): StaffRules stop anyone locking the platform out.
    app.MapGet("/v1/admin/staff", async (HttpContext ctx, IStaffDirectory staff) =>
    {
        if (!Access.Can(ActorRoles(ctx), "staff.manage")) return Forbidden("staff.manage");
        return await StaffCall(async () => Results.Json(await staff.List(), WebJson));
    });

    app.MapPost("/v1/admin/staff", async (HttpContext ctx, IStaffDirectory staff, StaffInviteBody body) =>
    {
        if (!Access.Can(ActorRoles(ctx), "staff.manage")) return Forbidden("staff.manage");
        if (body.Email is null || body.FirstName is null || body.Roles is null) return Missing(("email", body.Email), ("firstName", body.FirstName), ("roles", body.Roles));
        var invite = new StaffInvite(body.Email.Trim(), body.FirstName.Trim(), (body.LastName ?? "").Trim(), body.Roles);
        return await StaffCall(async () =>
        {
            var problems = StaffRules.InviteProblems(invite, await staff.List());
            if (problems.Count > 0)
            {
                return Results.Problem(statusCode: 422, title: "The invitation is not valid", detail: problems[0], type: Problems + "invalid-invite",
                    extensions: new Dictionary<string, object?> { ["errors"] = problems.Select(m => new { field = "invite", code = "invalid", message = m }).ToArray() });
            }
            var (account, emailSent) = await staff.Invite(invite);
            Audit.Describe(ctx, new AuditDetail("Staff member invited", "staff", account.Id, null, JsonSerializer.SerializeToElement(new { email = account.Email, roles = account.Roles }, WebJson)));
            return Results.Json(new { account, emailSent }, WebJson, statusCode: 201);
        });
    });

    app.MapPut("/v1/admin/staff/{staffId}/roles", async (HttpContext ctx, IStaffDirectory staff, string staffId, StaffRolesBody body) =>
    {
        if (!Access.Can(ActorRoles(ctx), "staff.manage")) return Forbidden("staff.manage");
        if (body.Roles is null) return Missing(("roles", null));
        return await StaffCall(async () =>
        {
            var accounts = await staff.List();
            var reason = StaffRules.RoleChangeProblem(accounts, ctx.Request.Headers["X-Actor-Id"].ToString(), staffId, body.Roles);
            if (reason is not null) return Refused(reason);
            var before = accounts.First(a => a.Id == staffId).Roles;
            var roles = StaffRules.Known(body.Roles);
            await staff.SetRoles(staffId, roles);
            Audit.Describe(ctx, new AuditDetail("Staff roles changed", "staff", staffId, JsonSerializer.SerializeToElement(new { roles = before }, WebJson),
                JsonSerializer.SerializeToElement(new { roles }, WebJson)));
            return Results.Json(new { id = staffId, roles }, WebJson);
        });
    });

    app.MapPut("/v1/admin/staff/{staffId}/enabled", async (HttpContext ctx, IStaffDirectory staff, string staffId, StaffEnabledBody body) =>
    {
        if (!Access.Can(ActorRoles(ctx), "staff.manage")) return Forbidden("staff.manage");
        if (body.Enabled is not { } enabled) return Missing(("enabled", null));
        return await StaffCall(async () =>
        {
            var reason = StaffRules.EnabledChangeProblem(await staff.List(), ctx.Request.Headers["X-Actor-Id"].ToString(), staffId, enabled);
            if (reason is not null) return Refused(reason);
            await staff.SetEnabled(staffId, enabled);
            Audit.Describe(ctx, new AuditDetail(enabled ? "Staff account enabled" : "Staff account disabled", "staff", staffId, null, JsonSerializer.SerializeToElement(new { enabled }, WebJson)));
            return Results.Json(new { id = staffId, enabled }, WebJson);
        });
    });

    app.MapPost("/v1/admin/staff/{staffId}/invite", async (HttpContext ctx, IStaffDirectory staff, string staffId) =>
    {
        if (!Access.Can(ActorRoles(ctx), "staff.manage")) return Forbidden("staff.manage");
        return await StaffCall(async () =>
        {
            if ((await staff.List()).All(a => a.Id != staffId)) return Results.Problem(statusCode: 404, title: "Not found", detail: "There is no such staff account.", type: Problems + "not-found");
            var emailSent = await staff.ResendInvite(staffId);
            Audit.Describe(ctx, new AuditDetail("Staff invitation sent again", "staff", staffId, null, JsonSerializer.SerializeToElement(new { emailSent }, WebJson)));
            return Results.Json(new { emailSent }, WebJson);
        });
    });
}

app.MapReverseProxy(proxy =>
{
    // A service that did not answer: a problem like every other error, instead of an empty page.
    proxy.Use(async (ctx, next) =>
    {
        await next(ctx);
        if (ctx.GetForwarderErrorFeature() is null || ctx.Response.HasStarted || ctx.RequestAborted.IsCancellationRequested) return;
        await Results.Problem(statusCode: ctx.Response.StatusCode, title: "This part of the service is not answering", detail: "Try again in a minute.",
            type: Problems + "service-unavailable").ExecuteAsync(ctx);
    });
    proxy.UseSessionAffinity();
    proxy.UseLoadBalancing();
    proxy.UsePassiveHealthChecks();
});
app.Run();

/// <summary>Keycloak problems become plain answers: 503 when not connected, 502 when it refuses.</summary>
static async Task<IResult> StaffCall(Func<Task<IResult>> work)
{
    try
    {
        return await work();
    }
    catch (StaffDirectoryNotConfiguredException e)
    {
        return Results.Problem(statusCode: 503, title: "Staff accounts are not connected", detail: e.Message, type: Problems + "not-configured");
    }
    catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
    {
        return Results.Problem(statusCode: 502, title: "The sign-in service did not answer", detail: "Try again in a moment.", type: Problems + "identity-provider");
    }
    catch (StaffDirectoryException e)
    {
        return Results.Problem(statusCode: 502, title: "The sign-in service refused the change", detail: e.Message, type: Problems + "identity-provider");
    }
}

static IResult Refused(string reason) => Results.Problem(statusCode: 409, title: "This change is not allowed", detail: reason, type: Problems + "staff-change-refused");

static IResult Missing(params (string Field, object? Value)[] fields) => Results.Problem(statusCode: 400, title: "Request is not valid", detail: "One or more fields are invalid.",
    type: Problems + "validation", extensions: new Dictionary<string, object?> { ["errors"] = fields.Where(f => f.Value is null).Select(f => new { field = f.Field, code = "invalid_type", message = "This is required." }).ToArray() });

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
    /// <summary>A few connections are enough for the audit log and repeated requests; the library's own limit is 100 for each copy.</summary>
    private static string PoolOf(string connection)
    {
        var settings = new NpgsqlConnectionStringBuilder(connection);
        if (settings.MaxPoolSize == 100) settings.MaxPoolSize = 10;
        return settings.ConnectionString;
    }

    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);
    private const string Problems = "https://docs.property-intelligence.local/problems/";

    [GeneratedRegex("^[A-Za-z0-9._-]{1,64}$")]
    private static partial Regex SafeCorrelationId();
}
