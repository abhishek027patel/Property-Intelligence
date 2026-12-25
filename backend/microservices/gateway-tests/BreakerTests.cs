using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

namespace GatewayTests;

/// <summary>The gateway in front of a monolith that is not there (port 1 refuses every connection).</summary>
public sealed class GatewayWithoutBackend : WebApplicationFactory<Program>
{
    public GatewayWithoutBackend()
    {
        Environment.SetEnvironmentVariable("ReverseProxy__Clusters__monolith__Destinations__d1__Address", "http://127.0.0.1:1");
        Environment.SetEnvironmentVariable("AUTH_MODE", "dev-header");
    }
}

public sealed class BreakerTests(GatewayWithoutBackend gateway) : IClassFixture<GatewayWithoutBackend>
{
    [Fact]
    public async Task AServiceThatDoesNotAnswerIsLeftAloneForAWhile()
    {
        var client = gateway.CreateClient();
        client.DefaultRequestHeaders.Add("X-Actor-Role", "operations");
        client.DefaultRequestHeaders.Add("X-Actor-Id", "breaker-test");
        var first = await client.GetAsync("/v1/ops/jobs");
        Assert.Equal(HttpStatusCode.BadGateway, first.StatusCode);
        Assert.Equal("application/problem+json", first.Content.Headers.ContentType?.MediaType);
        Assert.Equal("This part of the service is not answering", (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("title").GetString());

        var status = first.StatusCode;
        for (var i = 0; i < 30 && status != HttpStatusCode.ServiceUnavailable; i++) status = (await client.GetAsync("/v1/ops/jobs")).StatusCode;
        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        var paused = await client.GetAsync("/v1/ops/jobs");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, paused.StatusCode);
        Assert.Equal("application/problem+json", paused.Content.Headers.ContentType?.MediaType);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/healthz")).StatusCode);
    }
}

public sealed class IdempotencyTests
{
    [Fact]
    public async Task AKeyIsClaimedOnceAndItsAnswerIsKept()
    {
        var store = new Gateway.MemoryIdempotencyStore();
        Assert.True((await store.Claim("a")).Mine);
        Assert.Equal(new Gateway.KeyClaim(false, null), await store.Claim("a"));
        await store.Finish("a", new Gateway.KeptAnswer(201, "{}", []));
        Assert.Equal(201, (await store.Claim("a")).Answer?.Status);
        await store.Claim("b");
        await store.Release("b");
        Assert.True((await store.Claim("b")).Mine);
    }

    [Fact]
    public void AKeptAnswerIsSealedWithItsKey()
    {
        var bytes = Gateway.PgIdempotencyStore.Seal("the key", new Gateway.KeptAnswer(201, "{\"phone\":\"98765\"}", new() { ["ETag"] = "\"1\"" }));
        Assert.DoesNotContain("98765", System.Text.Encoding.UTF8.GetString(bytes), StringComparison.Ordinal);
        Assert.Equal("{\"phone\":\"98765\"}", Gateway.PgIdempotencyStore.Open("the key", bytes).Body);
        Assert.ThrowsAny<System.Security.Cryptography.CryptographicException>(() => Gateway.PgIdempotencyStore.Open("another", bytes));
    }
}
