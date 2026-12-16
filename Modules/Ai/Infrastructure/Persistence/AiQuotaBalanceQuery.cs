using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.PersistenceModel;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Ai.Infrastructure.Persistence;

public sealed class AiQuotaBalanceQuery(AiDbContext context) : IAiQuotaBalanceQuery {
    public async Task<AiUsageTotals?> GetQuotaBalanceAsync(
        UserId userId,
        DateTime periodStartUtc,
        DateTime asOfUtc,
        CancellationToken cancellationToken) {
        IQueryable<AiQuotaReservation> estimates = context.AiQuotaReservations.AsNoTracking()
            .Where(row => row.State == AiQuotaReservationState.Orphaned || row.State == AiQuotaReservationState.Estimated);
        IQueryable<AiQuotaReservation> expired = context.AiQuotaReservations.AsNoTracking()
            .Where(row => row.State == AiQuotaReservationState.Pending && row.ExpiresOnUtc <= asOfUtc);
        var balance = await context.AiQuotaPeriods.AsNoTracking()
            .Where(period => period.UserId == userId && period.PeriodStartUtc == periodStartUtc)
            .Select(period => new {
                period.ConsumedInputTokens,
                period.ConsumedOutputTokens,
                period.ReservedInputTokens,
                period.ReservedOutputTokens,
                ExpiredInput = expired.AsNoTracking()
                    .Where(row => row.UserId == period.UserId && row.PeriodStartUtc == period.PeriodStartUtc)
                    .Sum(row => row.ReservedInputTokens),
                ExpiredOutput = expired.AsNoTracking()
                    .Where(row => row.UserId == period.UserId && row.PeriodStartUtc == period.PeriodStartUtc)
                    .Sum(row => row.ReservedOutputTokens),
                EstimatedInput = estimates.AsNoTracking()
                    .Where(row => row.UserId == period.UserId && row.PeriodStartUtc == period.PeriodStartUtc)
                    .Sum(row => row.ReservedInputTokens),
                EstimatedOutput = estimates.AsNoTracking()
                    .Where(row => row.UserId == period.UserId && row.PeriodStartUtc == period.PeriodStartUtc)
                    .Sum(row => row.ReservedOutputTokens),
            })
            .SingleOrDefaultAsync(cancellationToken);

        // Settled estimates and orphans have moved to consumption. Expired pending rows still
        // count against reservations until the next writer materializes the same transition.
        return balance is null ? null : new AiUsageTotals(
            balance.ConsumedInputTokens - balance.EstimatedInput,
            balance.ConsumedOutputTokens - balance.EstimatedOutput) {
            ReservedInputTokens = balance.ReservedInputTokens - balance.ExpiredInput,
            ReservedOutputTokens = balance.ReservedOutputTokens - balance.ExpiredOutput,
            EstimatedInputTokens = balance.EstimatedInput + balance.ExpiredInput,
            EstimatedOutputTokens = balance.EstimatedOutput + balance.ExpiredOutput,
        };
    }
}
