using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using StackExchange.Redis;

namespace FoodDiary.Modules.Identity.Infrastructure.Authentication;

public sealed class RedisAuthEmailSendLimiter(IConnectionMultiplexer connectionMultiplexer) : IAuthEmailSendLimiter {
    public async Task<bool> TryAcquireAsync(string email, AuthEmailPurpose purpose, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        string key = AuthEmailSendPolicy.Key(email, purpose);
        const string script = """
            local time = redis.call('TIME')
            local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
            local window = tonumber(ARGV[1])
            redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
            if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
            local last = redis.call('ZREVRANGE', KEYS[1], 0, 0, 'WITHSCORES')
            if #last > 0 and now - tonumber(last[2]) < tonumber(ARGV[3]) then return 0 end
            redis.call('ZADD', KEYS[1], now, now)
            redis.call('PEXPIRE', KEYS[1], window)
            return 1
            """;
        RedisResult result = await connectionMultiplexer.GetDatabase().ScriptEvaluateAsync(
            script, [key], [AuthEmailSendPolicy.WindowMilliseconds, AuthEmailSendPolicy.MaximumSends, AuthEmailSendPolicy.MinimumIntervalMilliseconds])
            .WaitAsync(cancellationToken);
        return (int)result == 1;
    }
}
