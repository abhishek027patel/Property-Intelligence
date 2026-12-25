using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Gateway;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace GatewayTests;

/// <summary>packages/domain/test/vectors/staff.json: the TypeScript rules pass the same cases.</summary>
public sealed class StaffRuleCases
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private static readonly JsonElement Vectors = Load();

    private static JsonElement Load()
    {
        // Walk up from the test output folder to the repository root.
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var file = Path.Combine(dir.FullName, "packages", "domain", "test", "vectors", "staff.json");
            if (File.Exists(file)) return JsonDocument.Parse(File.ReadAllText(file)).RootElement.Clone();
        }
        throw new FileNotFoundException("Shared rule cases (staff.json) not found");
    }

    private static StaffAccount[] Accounts(JsonElement c) => c.GetProperty("accounts").Deserialize<StaffAccount[]>(Web)!;
    private static string[] Strings(JsonElement e) => e.EnumerateArray().Select(x => x.GetString()!).ToArray();
    private static string? Expected(JsonElement c) => c.GetProperty("expected").ValueKind == JsonValueKind.Null ? null : c.GetProperty("expected").GetString();

    [Fact]
    public void IsEmail()
    {
        foreach (var c in Vectors.GetProperty("isEmail").EnumerateArray())
            Assert.True(StaffRules.IsEmail(c.GetProperty("value").GetString()!) == c.GetProperty("expected").GetBoolean(), c.GetProperty("value").GetString());
    }

    [Fact]
    public void InviteProblems()
    {
        foreach (var c in Vectors.GetProperty("inviteProblems").EnumerateArray())
        {
            var i = c.GetProperty("invite");
            var invite = new StaffInvite(i.GetProperty("email").GetString()!, i.GetProperty("firstName").GetString()!, i.GetProperty("lastName").GetString()!, Strings(i.GetProperty("roles")));
            var existing = c.GetProperty("existing").Deserialize<StaffAccount[]>(Web)!;
            Assert.Equal(Strings(c.GetProperty("expected")), StaffRules.InviteProblems(invite, existing).ToArray());
        }
    }

    [Fact]
    public void RoleAndEnabledChanges()
    {
        foreach (var c in Vectors.GetProperty("roleChangeProblem").EnumerateArray())
            Assert.Equal(Expected(c), StaffRules.RoleChangeProblem(Accounts(c), c.GetProperty("actorId").GetString()!, c.GetProperty("targetId").GetString()!, Strings(c.GetProperty("roles"))));
        foreach (var c in Vectors.GetProperty("enabledChangeProblem").EnumerateArray())
            Assert.Equal(Expected(c), StaffRules.EnabledChangeProblem(Accounts(c), c.GetProperty("actorId").GetString()!, c.GetProperty("targetId").GetString()!, c.GetProperty("enabled").GetBoolean()));
    }
}

public sealed class StaffEndpointTests(LiveGateway gateway) : IClassFixture<LiveGateway>
{
    private HttpClient As(WebApplicationFactory<Program> app, string role, string id)
    {
        var client = app.CreateClient();
        client.DefaultRequestHeaders.Add("X-Actor-Role", role);
        client.DefaultRequestHeaders.Add("X-Actor-Id", id);
        return client;
    }

    private static Task<HttpResponseMessage> Send(HttpClient client, HttpMethod method, string path, string json)
    {
        var request = new HttpRequestMessage(method, path) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString());
        return client.SendAsync(request);
    }

    private static async Task<string?> Detail(HttpResponseMessage res) => (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString();

    [Fact]
    public async Task InviteChangeRolesDisableAndNoLockOut()
    {
        var directory = new MemoryStaffDirectory([new StaffAccount("adm-1", "admin@example.test", "Admin", "One", ["platform_admin"], true, false, null)]);
        using var app = gateway.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IStaffDirectory>(directory)));
        var admin = As(app, "platform_admin", "adm-1");

        Assert.Equal(HttpStatusCode.Forbidden, (await As(app, "operations", "ops-1").GetAsync("/v1/admin/staff")).StatusCode);
        var invited = await Send(admin, HttpMethod.Post, "/v1/admin/staff", "{\"email\":\" Asha@Example.test \",\"firstName\":\"Asha\",\"roles\":[\"qa\"]}");
        Assert.Equal(HttpStatusCode.Created, invited.StatusCode);
        var body = await invited.Content.ReadFromJsonAsync<JsonElement>();
        var asha = body.GetProperty("account").GetProperty("id").GetString()!;
        Assert.Equal("asha@example.test", body.GetProperty("account").GetProperty("email").GetString());
        Assert.False(body.GetProperty("emailSent").GetBoolean());

        var again = await Send(admin, HttpMethod.Post, "/v1/admin/staff", "{\"email\":\"asha@example.test\",\"firstName\":\"Asha\",\"roles\":[\"admin\"]}");
        Assert.Equal((HttpStatusCode)422, again.StatusCode);
        Assert.Equal("This email already has a staff account.", await Detail(again));

        Assert.Equal(HttpStatusCode.OK, (await Send(admin, HttpMethod.Put, $"/v1/admin/staff/{asha}/roles", "{\"roles\":[\"qa\",\"operations\"]}")).StatusCode);
        var self = await Send(admin, HttpMethod.Put, "/v1/admin/staff/adm-1/roles", "{\"roles\":[\"operations\"]}");
        Assert.Equal(HttpStatusCode.Conflict, self.StatusCode);
        Assert.Equal("You cannot remove your own platform admin role. Ask another platform admin.", await Detail(self));
        var selfOff = await Send(admin, HttpMethod.Put, "/v1/admin/staff/adm-1/enabled", "{\"enabled\":false}");
        Assert.Equal("You cannot disable your own account.", await Detail(selfOff));
        Assert.Equal(HttpStatusCode.OK, (await Send(admin, HttpMethod.Put, $"/v1/admin/staff/{asha}/enabled", "{\"enabled\":false}")).StatusCode);

        var list = await admin.GetFromJsonAsync<JsonElement[]>("/v1/admin/staff");
        Assert.Equal(new string?[] { "platform_admin" }, list![0].GetProperty("roles").EnumerateArray().Select(r => r.GetString()).ToArray());
        Assert.Equal(new string?[] { "operations", "qa" }, list[1].GetProperty("roles").EnumerateArray().Select(r => r.GetString()).ToArray());
        Assert.False(list[1].GetProperty("enabled").GetBoolean());
    }

    [Fact]
    public async Task WithoutKeycloakConnectedThePageSaysHow()
    {
        var res = await As(gateway, "platform_admin", "adm-1").GetAsync("/v1/admin/staff");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Contains("STAFF_ADMIN_CLIENT_SECRET", await Detail(res));
    }
}

public sealed class RequestLimitTests(LiveGateway gateway) : IClassFixture<LiveGateway>
{
    [Fact]
    public async Task CouponChecksAreLimitedPerAccountWithRetryAfter()
    {
        var client = gateway.CreateClient();
        client.DefaultRequestHeaders.Add("X-Actor-Role", "customer");
        client.DefaultRequestHeaders.Add("X-Actor-Id", "cust-limit-gw");
        // The quote itself goes to the monolith (not reachable in tests): only the limit's answer matters here.
        for (var i = 0; i < 10; i++)
        {
            var res = await client.GetAsync($"/v1/properties/P1/quote?product=x&coupon=TRY{i}");
            Assert.NotEqual((HttpStatusCode)429, res.StatusCode);
        }
        var refused = await client.GetAsync("/v1/properties/P1/quote?product=x&coupon=TRY10");
        Assert.Equal((HttpStatusCode)429, refused.StatusCode);
        Assert.True(int.Parse(refused.Headers.GetValues("Retry-After").Single(), System.Globalization.CultureInfo.InvariantCulture) > 0);
        var detail = (await refused.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString();
        Assert.StartsWith("Trying coupon codes: too many in a short time.", detail);

        var other = gateway.CreateClient();
        other.DefaultRequestHeaders.Add("X-Actor-Role", "customer");
        other.DefaultRequestHeaders.Add("X-Actor-Id", "cust-other-gw");
        Assert.NotEqual((HttpStatusCode)429, (await other.GetAsync("/v1/properties/P1/quote?product=x&coupon=A1B2")).StatusCode);
    }

    [Fact]
    public void ForwardedAddressesAreBelievedOnlyFromTrustedNetworks()
    {
        var options = new Microsoft.AspNetCore.Builder.ForwardedHeadersOptions();
        RequestLimits.TrustProxies(options, null);
        Assert.Contains(options.KnownIPNetworks, n => n.BaseAddress.ToString() == "10.0.0.0" && n.PrefixLength == 8);
        RequestLimits.TrustProxies(options, "none");
        Assert.Empty(options.KnownIPNetworks);
        Assert.Empty(options.KnownProxies);
        RequestLimits.TrustProxies(options, "203.0.113.7");
        Assert.Equal(32, Assert.Single(options.KnownIPNetworks).PrefixLength);
        RequestLimits.TrustProxies(options, "10.1.2.3/12");
        Assert.Equal("10.0.0.0/12", Assert.Single(options.KnownIPNetworks).ToString());
    }
}
