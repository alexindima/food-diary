using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using StackExchange.Redis;

namespace FoodDiary.Modules.Export.Infrastructure.Services;

public sealed class RedisCycleExportCodeStore(IConnectionMultiplexer connection, IDataProtectionProvider protection, TimeProvider clock)
    : CycleExportCodeStore(protection, clock) {
    private const int MaxRetries = 8;

    private protected override async Task<bool> UpdateAsync(
        Guid userId, Func<State?, (State? Next, bool Accepted)> update, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        IDatabase database = connection.GetDatabase();
        RedisKey key = $"fooddiary:cycle-export-code:v1:{userId:N}";
        for (int attempt = 0; attempt < MaxRetries; attempt++) {
            RedisValue raw = await database.StringGetAsync(key).WaitAsync(cancellationToken);
            State? current = raw.IsNull ? null : JsonSerializer.Deserialize<State>(raw.ToString());
            (State? next, bool accepted) = update(current);
            if (next is null) {
                return false;
            }

            // Only the writer that still owns the exact state it checked can accept a code.
            ITransaction transaction = database.CreateTransaction();
            transaction.AddCondition(raw.IsNull ? Condition.KeyNotExists(key) : Condition.StringEqual(key, raw));
            Task<bool> write = transaction.StringSetAsync(key, JsonSerializer.Serialize(next), SendWindow);
            // Once dispatched we need the outcome so a cancelled delivery can revoke its own challenge.
            cancellationToken.ThrowIfCancellationRequested();
            if (await transaction.ExecuteAsync()) {
                return await write && accepted;
            }
        }

        return false;
    }
}
