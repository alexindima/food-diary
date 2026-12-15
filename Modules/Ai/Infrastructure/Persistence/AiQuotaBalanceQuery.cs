using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.PersistenceModel;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Ai.Infrastructure.Persistence;

public sealed class AiQuotaBalanceQuery(AiDbContext context) : IAiQuotaBalanceQuery {
    public async Task<AiUsageTotals?> GetQuotaBalanceAsync(
        UserId userId,
        DateTime periodStartUtc,
        CancellationToken cancellationToken) {
        IQueryable<AiQuotaReservation> estimates = context.AiQuotaReservations.AsNoTracking()
            .Where(reservation => reservation.State == AiQuotaReservationState.Orphaned);
        var balance = await context.AiQuotaPeriods.AsNoTracking()
            .Where(period => period.UserId == userId && period.PeriodStartUtc == periodStartUtc)
            .Select(period => new {
                period.ConsumedInputTokens,
                period.ConsumedOutputTokens,
                period.ReservedInputTokens,
                period.ReservedOutputTokens,
                EstimatedInput = estimates.AsNoTracking()
                    .Where(row => row.UserId == period.UserId && row.PeriodStartUtc == period.PeriodStartUtc)
                    .Sum(row => row.ReservedInputTokens),
                EstimatedOutput = estimates.AsNoTracking()
                    .Where(row => row.UserId == period.UserId && row.PeriodStartUtc == period.PeriodStartUtc)
                    .Sum(row => row.ReservedOutputTokens),
            })
            .SingleOrDefaultAsync(cancellationToken);

        // The ledger already counts orphaned reservations as consumed. Split them out once.
        return balance is null ? null : new AiUsageTotals(
            balance.ConsumedInputTokens - balance.EstimatedInput,
            balance.ConsumedOutputTokens - balance.EstimatedOutput) {
            ReservedInputTokens = balance.ReservedInputTokens,
            ReservedOutputTokens = balance.ReservedOutputTokens,
            EstimatedInputTokens = balance.EstimatedInput,
            EstimatedOutputTokens = balance.EstimatedOutput,
        };
    }
}
