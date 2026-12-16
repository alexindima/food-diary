using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public interface IAiQuotaBalanceQuery {
    Task<AiUsageTotals?> GetQuotaBalanceAsync(
        UserId userId,
        DateTime periodStartUtc,
        DateTime asOfUtc,
        CancellationToken cancellationToken);
}
