using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace GatewayTests;

/// <summary>Customers, staff and vendors each sign in with their own Keycloak: a token gives the role of the realm it came from.</summary>
public sealed class SignInTests
{
    private static readonly Dictionary<string, RsaSecurityKey> Keys = new[] { "staff", "customers", "partners" }.ToDictionary(r => r, r => new RsaSecurityKey(RSA.Create(2048)) { KeyId = r });
    private static string Issuer(string realm) => $"https://{realm}.example.test/realms/pi-{realm}";

    private static WebApplicationFactory<Program> Gateway(bool partners) => new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
    {
        b.UseSetting("AUTH_MODE", "oidc");
        b.UseSetting("Platform:Live", "true");
        b.UseSetting("OIDC_STAFF_ISSUER", Issuer("staff"));
        b.UseSetting("OIDC_CUSTOMER_ISSUER", Issuer("customers"));
        if (partners) b.UseSetting("OIDC_PARTNER_ISSUER", Issuer("partners"));
        b.ConfigureTestServices(services =>
        {
            foreach (var (realm, key) in Keys)
            {
                services.Configure<JwtBearerOptions>(realm, o =>
                {
                    o.Configuration = new OpenIdConnectConfiguration { Issuer = Issuer(realm) };
                    o.Configuration.SigningKeys.Add(key);
                });
            }
        });
    });

    private static async Task<HttpResponseMessage> Me(WebApplicationFactory<Program> gateway, string issuer, string signedBy, string[] roles)
    {
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer(issuer), Audience = "pi-api", Expires = DateTime.UtcNow.AddMinutes(5),
            Claims = new Dictionary<string, object> { ["sub"] = "someone", ["name"] = "Some One", ["realm_access"] = new Dictionary<string, object> { ["roles"] = roles } },
            SigningCredentials = new SigningCredentials(Keys[signedBy], SecurityAlgorithms.RsaSha256),
        });
        var client = gateway.CreateClient();
        client.DefaultRequestHeaders.Add("Authorization", $"Bearer {token}");
        client.DefaultRequestHeaders.Add("X-Actor-Role", "platform_admin"); // what a client says about itself is dropped
        return await client.GetAsync("/v1/me");
    }

    private static async Task<string[]> Roles(HttpResponseMessage res)
    {
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("roles").EnumerateArray().Select(r => r.GetString()!).ToArray();
    }

    [Fact]
    public async Task EachRealmGivesOnlyItsOwnRole()
    {
        await using var gateway = Gateway(partners: true);
        string[] claimed = ["platform_admin", "vendor_manager"];
        Assert.Equal(claimed.Order(), (await Roles(await Me(gateway, "staff", "staff", claimed))).Order());
        Assert.Equal(["customer"], await Roles(await Me(gateway, "customers", "customers", claimed)));
        Assert.Equal(["vendor"], await Roles(await Me(gateway, "partners", "partners", claimed)));
        Assert.Equal(HttpStatusCode.Unauthorized, (await Me(gateway, "staff", "partners", claimed)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Me(gateway, "staff", "staff", ["vendor"])).StatusCode);
    }

    [Fact]
    public async Task WithoutAPartnerRealmNoVendorGetsIn()
    {
        await using var gateway = Gateway(partners: false);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Me(gateway, "partners", "partners", [])).StatusCode);
    }
}
