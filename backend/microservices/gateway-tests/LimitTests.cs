using Gateway;
using Microsoft.Extensions.Logging.Abstractions;
using StackExchange.Redis;

namespace GatewayTests;

/// <summary>Request limits shared through Redis (ADR-007). With TEST_REDIS_URL against a real one.</summary>
public sealed class LimitTests
{
    [Fact]
    public async Task CopiesOfTheGatewayCountTogether()
    {
        var url = Environment.GetEnvironmentVariable("TEST_REDIS_URL");
        if (string.IsNullOrEmpty(url)) return; // CI starts one
        await using var one = await ConnectionMultiplexer.ConnectAsync(RedisCounter.Options(url));
        await using var two = await ConnectionMultiplexer.ConnectAsync(RedisCounter.Options(url));
        Assert.True(one.IsConnected && two.IsConnected);
        var a = new RedisCounter(one, NullLogger.Instance);
        var b = new RedisCounter(two, NullLogger.Instance);
        // A day, so that the test does not run across the end of a window.
        var key = $"test:{Guid.NewGuid()}";
        Assert.Equal(0, await a.HitAsync(key, 2, 86_400));
        Assert.Equal(0, await b.HitAsync(key, 2, 86_400));
        Assert.True(await a.HitAsync(key, 2, 86_400) > 0);
        Assert.True(await b.HitAsync(key, 2, 86_400) > 0);
        var start = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() / 86_400_000 * 86_400_000;
        Assert.Equal(4, (int)await one.GetDatabase().StringGetAsync($"pi:limit:{key}:{start}"));
    }

    [Fact]
    public async Task WithoutRedisEachCopyCountsByItself()
    {
        await using var nowhere = await ConnectionMultiplexer.ConnectAsync(RedisCounter.Options("redis://127.0.0.1:1"));
        var counter = new RedisCounter(nowhere, NullLogger.Instance);
        Assert.Equal(0, await counter.HitAsync("k", 1, 60));
        Assert.True(await counter.HitAsync("k", 1, 60) > 0);
    }

    [Fact]
    public void ReadsTheSameAddressAsTheOtherApps()
    {
        var options = RedisCounter.Options("rediss://api:a%2Fb@cache.example.test:6380");
        Assert.Equal(("api", "a/b", true), (options.User, options.Password, options.Ssl));
        Assert.Contains("6380", options.EndPoints[0].ToString());
    }
}
