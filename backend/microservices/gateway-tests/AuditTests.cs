using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Gateway;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;

namespace GatewayTests;

/// <summary>The gateway with the platform group live and development sign-in, the audit log in memory.</summary>
public sealed class LiveGateway : WebApplicationFactory<Program>
{
    public LiveGateway()
    {
        Environment.SetEnvironmentVariable("Platform__Live", "true");
        Environment.SetEnvironmentVariable("AUTH_MODE", "dev-header");
        Environment.SetEnvironmentVariable("AUDIT_DATABASE_URL", null);
    }
}

public sealed class PlatformTests(LiveGateway gateway) : IClassFixture<LiveGateway>
{
    private HttpClient As(string role, string id, string name = "")
    {
        var client = gateway.CreateClient();
        client.DefaultRequestHeaders.Add("X-Actor-Role", role);
        client.DefaultRequestHeaders.Add("X-Actor-Id", id);
        if (name.Length > 0) client.DefaultRequestHeaders.Add("X-Actor-Name", name);
        return client;
    }

    private static Task<HttpResponseMessage> Post(HttpClient client, string path, string json)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString());
        return client.SendAsync(request);
    }

    /// <summary>The record is written after the response (as in the monolith), so look for it for up to two seconds.</summary>
    private static async Task<JsonElement[]> AuditUntil(HttpClient client, string query, Func<JsonElement[], bool> done)
    {
        JsonElement[] rows = [];
        for (var i = 0; i < 40; i++)
        {
            rows = (await client.GetFromJsonAsync<JsonElement[]>($"/v1/admin/audit?{query}")) ?? [];
            if (done(rows)) break;
            await Task.Delay(50);
        }
        return rows;
    }

    [Fact]
    public async Task MeListsThePermissionsOfTheRoles()
    {
        var me = await As("security_admin", "sec-1", "Sec One").GetFromJsonAsync<JsonElement>("/v1/me");
        Assert.Equal("sec-1", me.GetProperty("id").GetString());
        Assert.Equal("Sec One", me.GetProperty("name").GetString());
        Assert.Equal(new string?[] { "audit.export", "audit.view", "integrations.view", "privacy.archive", "privacy.manage" },
            me.GetProperty("permissions").EnumerateArray().Select(p => p.GetString()).ToArray());
        var customer = await As("customer", "c-1").GetFromJsonAsync<JsonElement>("/v1/me");
        Assert.Empty(customer.GetProperty("permissions").EnumerateArray());
    }

    [Theory]
    [InlineData("forged entry", false)]
    [InlineData("<script>", false)]
    [InlineData("req-42_a.b", true)]
    public async Task OnlyPlainCorrelationIdsAreKept(string sent, bool kept)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "/v1/me");
        request.Headers.TryAddWithoutValidation("X-Correlation-Id", sent);
        var res = await As("customer", "c-1").SendAsync(request);
        var id = Assert.Single(res.Headers.GetValues("X-Correlation-Id"));
        if (kept) Assert.Equal(sent, id);
        else Assert.True(Guid.TryParse(id, out _), id);
    }

    [Fact]
    public async Task OnlyRolesWithAuditViewReadTheLog()
    {
        Assert.Equal(HttpStatusCode.OK, (await As("operations", "ops-1").GetAsync("/v1/admin/audit")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await As("customer", "c-1").GetAsync("/v1/admin/audit")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Post(As("operations", "ops-1"), "/v1/admin/audit/export", "{}")).StatusCode);
    }

    [Fact]
    public async Task AnExportIsItselfAuditedAndARefusedOneIsNot()
    {
        var refused = await Post(As("customer", "c-export"), "/v1/admin/audit/export", "{}");
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);

        var res = await Post(As("security_admin", "sec-export", "Sec Export"), "/v1/admin/audit/export", "{\"q\":\"=cmd\",\"limit\":\"10\"}");
        res.EnsureSuccessStatusCode();
        Assert.Equal("text/csv; charset=utf-8", res.Content.Headers.ContentType?.ToString());
        Assert.StartsWith("\"Time\",\"Actor\"", await res.Content.ReadAsStringAsync());

        var rows = await AuditUntil(As("operations", "ops-1"), "actorId=sec-export", r => r.Length > 0);
        var entry = Assert.Single(rows);
        Assert.Equal("Audit log exported (0 rows)", entry.GetProperty("action").GetString());
        Assert.Equal("Sec Export", entry.GetProperty("actorName").GetString());
        Assert.Equal("=cmd", entry.GetProperty("after").GetProperty("text").GetString());
        Assert.Empty(await AuditUntil(As("operations", "ops-1"), "actorId=c-export", _ => false));
    }
}

public sealed class RecorderTests
{
    private static string Base64Url(string json) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(json)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    [Fact]
    public async Task AServicesDetailIsRecordedAndNeverReachesTheBrowser()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        await using var app = builder.Build();
        var log = new MemoryAuditLog();
        app.UseAuditLog(log, app.Logger);
        var detail = Base64Url("{\"action\":\"Platform settings changed\",\"entityType\":\"settings\",\"entityId\":\"platform\",\"after\":{\"x\":1}}");
        app.MapPost("/v1/thing", (HttpContext ctx) =>
        {
            ctx.Response.Headers[Audit.DetailHeader] = detail;
            return Results.Ok(new { done = true });
        });
        app.MapPost("/v1/fails", (HttpContext ctx) =>
        {
            ctx.Response.Headers[Audit.DetailHeader] = detail;
            return Results.BadRequest();
        });
        app.MapPost("/v1/plain", () => Results.NoContent());
        app.MapPost("/v1/paid", (HttpContext ctx) =>
        {
            ctx.Response.Headers[Audit.DetailHeader] = Base64Url("{\"action\":\"Payment received online\",\"entityType\":\"job\",\"entityId\":\"JOB-1\",\"actorId\":\"razorpay-webhook\",\"actorName\":\"Payment gateway\"}");
            return Results.Ok();
        });
        app.MapGet("/v1/read", () => Results.Ok());
        await app.StartAsync();
        var client = app.GetTestClient();

        var request = new HttpRequestMessage(HttpMethod.Post, "/v1/thing");
        request.Headers.Add("X-Actor-Id", "adm-1");
        request.Headers.Add("X-Correlation-Id", "corr-1");
        var res = await client.SendAsync(request);
        Assert.False(res.Headers.Contains(Audit.DetailHeader));
        var failed = await client.PostAsync("/v1/fails", null);
        Assert.False(failed.Headers.Contains(Audit.DetailHeader));
        var plainRequest = new HttpRequestMessage(HttpMethod.Post, "/v1/plain");
        plainRequest.Headers.Add("X-Actor-Id", "adm-2");
        await client.SendAsync(plainRequest);
        await client.GetAsync("/v1/read");
        // Without a signed-in person: nothing is written, unless the service says in whose name (the payment gateway).
        await client.PostAsync("/v1/plain", null);
        await client.PostAsync("/v1/paid", null);

        IReadOnlyList<AuditRecord> rows = [];
        for (var i = 0; i < 40 && rows.Count < 3; i++)
        {
            rows = await log.Query(AuditQuery.Parse(_ => null));
            await Task.Delay(50);
        }
        Assert.Equal(3, rows.Count);
        var settings = Assert.Single(rows, r => r.EntityType == "settings");
        Assert.Equal("Platform settings changed", settings.Action);
        Assert.Equal("adm-1", settings.ActorId);
        Assert.Equal("corr-1", settings.CorrelationId);
        Assert.Equal(1, settings.After?.GetProperty("x").GetInt32());
        var plain = Assert.Single(rows, r => r.EntityType == "request");
        Assert.Equal("POST /v1/plain", plain.Action);
        Assert.Equal("adm-2", plain.ActorId);
        var paid = Assert.Single(rows, r => r.EntityType == "job");
        Assert.Equal("razorpay-webhook", paid.ActorId);
        Assert.Equal("Payment gateway", paid.ActorName);
    }

    [Theory]
    [InlineData("=SUM(A1)", "\"'=SUM(A1)\"")]
    [InlineData("-1", "\"'-1\"")]
    [InlineData("say \"hi\"", "\"say \"\"hi\"\"\"")]
    [InlineData("plain", "\"plain\"")]
    public void CsvCellsNeverRunAsFormulas(string value, string expected) => Assert.Equal(expected, Audit.CsvCell(value));

    [Fact]
    public void AServiceWritesOnlyAsThePlatform()
    {
        static JsonElement Entry(string json) => JsonDocument.Parse(json).RootElement;
        var id = Guid.NewGuid().ToString();
        var read = InternalAudit.Read(Entry($$"""{"id":"{{id}}","at":"2027-04-01T06:00:00.000Z","actorId":"adm-1","actorName":"A person","action":"Account deactivated: not used","entityType":"customer","entityId":"c-1","before":null,"after":{"lastSeenAt":"x"},"correlationId":null}"""));
        Assert.NotNull(read);
        Assert.Equal(("system", "Automatic", id), (read.ActorId, read.ActorName, read.Id));
        Assert.Null(InternalAudit.Read(Entry("""{"id":"x","at":"2027-04-01T06:00:00.000Z","action":"a","entityType":"b","entityId":"c"}""")));
        Assert.Null(InternalAudit.Read(Entry("[]")));
        Assert.True(InternalAudit.TokenFits("secret", "secret"));
        Assert.False(InternalAudit.TokenFits("", ""));
        Assert.False(InternalAudit.TokenFits("other", "secret"));
    }

    [Fact]
    public void EachPersonIsNamedOnceADay()
    {
        var clock = new Clock();
        var visits = new AccountVisits(new HttpClient(), "http://accounts", "t", Microsoft.Extensions.Logging.Abstractions.NullLogger.Instance, clock);
        Assert.NotNull(visits.Due("u-1", "Asha", "", ["customer"]));
        Assert.Null(visits.Due("u-1", "Asha", "", ["customer"]));
        Assert.NotNull(visits.Due("u-1", "Works", "", ["vendor"]));
        Assert.Null(visits.Due("job", "", "", ["system"]));
        clock.Now = clock.Now.AddDays(1);
        Assert.NotNull(visits.Due("u-1", "Asha", "", ["customer"]));
    }

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now = new(2027, 1, 1, 6, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [Fact]
    public void BrokenDetailIsIgnored()
    {
        Assert.Null(Audit.DecodeDetail("not base64 !!"));
        Assert.Null(Audit.DecodeDetail(Base64Url("{\"action\":\"x\"}")));
        Assert.NotNull(Audit.DecodeDetail(Base64Url("{\"action\":\"x\",\"entityType\":\"y\",\"entityId\":\"z\"}")));
    }

    [Fact]
    public void QueriesAreBoundedAndTimesNormalised()
    {
        var q = AuditQuery.Parse(k => k switch { "limit" => "999999", "from" => "2026-12-01T10:00:00+05:30", "to" => "not a time", _ => null });
        Assert.Equal(5000, q.Limit);
        Assert.Equal("2026-12-01T04:30:00.000Z", q.From);
        Assert.Null(q.To);
        Assert.Equal(500, AuditQuery.Parse(_ => null).Limit);
    }
}
