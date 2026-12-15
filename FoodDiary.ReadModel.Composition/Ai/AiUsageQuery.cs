using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Ai;

public sealed class AiUsageQuery(ICompositionReadContext context) : IAiUsageQuery {
    public Task<AiUsageSummary> GetSummaryForUserAsync(DateTime fromUtc, DateTime toUtc, UserId userId, CancellationToken cancellationToken) =>
        ReadSummaryAsync(CreateSummaryQuery(fromUtc, toUtc).AsNoTracking().Where(item => item.UserId == userId), cancellationToken);

    public async Task<AiUsageSummary> GetSummaryAsync(
        DateTime fromUtc,
        DateTime toUtc,
        CancellationToken cancellationToken = default) {
        IQueryable<AiUsage> query = CreateSummaryQuery(fromUtc, toUtc).AsNoTracking();

        return await ReadSummaryAsync(query, cancellationToken);
    }

    private async Task<AiUsageSummary> ReadSummaryAsync(IQueryable<AiUsage> query, CancellationToken cancellationToken) {

        AiUsageTotalsRow? totals = await GetSummaryTotalsAsync(query, cancellationToken);
        IReadOnlyList<AiUsageDailySummary> daily = await GetDailySummaryAsync(query, cancellationToken);
        IReadOnlyList<AiUsageBreakdown> byOperation = await GetBreakdownByOperationAsync(query, cancellationToken);
        IReadOnlyList<AiUsageBreakdown> byModel = await GetBreakdownByModelAsync(query, cancellationToken);
        IReadOnlyList<AiUsageUserSummary> byUser = await GetBreakdownByUserAsync(query, cancellationToken);

        return new AiUsageSummary(
            totals?.TotalTokens ?? 0,
            totals?.InputTokens ?? 0,
            totals?.OutputTokens ?? 0,
            daily,
            byOperation,
            byModel,
            byUser);
    }

    private IQueryable<AiUsage> CreateSummaryQuery(DateTime fromUtc, DateTime toUtc) {
        return context.AiUsages
            .AsNoTracking()
            .Where(x => x.CreatedOnUtc >= fromUtc && x.CreatedOnUtc < toUtc);
    }

    private static async Task<AiUsageTotalsRow?> GetSummaryTotalsAsync(IQueryable<AiUsage> query, CancellationToken cancellationToken) {
        return await query.AsNoTracking()
            .GroupBy(_ => 1)
            .Select(group => new AiUsageTotalsRow(
                group.Sum(x => (long)x.TotalTokens),
                group.Sum(x => (long)x.InputTokens),
                group.Sum(x => (long)x.OutputTokens)))
            .SingleOrDefaultAsync(cancellationToken);
    }

    private static async Task<IReadOnlyList<AiUsageDailySummary>> GetDailySummaryAsync(
        IQueryable<AiUsage> query,
        CancellationToken cancellationToken) {
        var byDay = await query.AsNoTracking()
            .GroupBy(x => x.CreatedOnUtc.Date)
            .Select(group => new {
                Date = group.Key,
                Total = group.Sum(x => (long)x.TotalTokens),
                Input = group.Sum(x => (long)x.InputTokens),
                Output = group.Sum(x => (long)x.OutputTokens),
            })
            .OrderBy(x => x.Date)
            .ToListAsync(cancellationToken);

        return byDay
            .ConvertAll(x => new AiUsageDailySummary(
                DateOnly.FromDateTime(x.Date),
                x.Total,
                x.Input,
                x.Output));
    }

    private static async Task<IReadOnlyList<AiUsageBreakdown>> GetBreakdownByOperationAsync(
        IQueryable<AiUsage> query,
        CancellationToken cancellationToken) {
        var byOperationRaw = await query.AsNoTracking()
            .GroupBy(x => x.Operation)
            .Select(group => new {
                group.Key,
                Total = group.Sum(x => (long)x.TotalTokens),
                Input = group.Sum(x => (long)x.InputTokens),
                Output = group.Sum(x => (long)x.OutputTokens),
            })
            .OrderByDescending(x => x.Total)
            .ToListAsync(cancellationToken);

        return byOperationRaw
            .ConvertAll(x => new AiUsageBreakdown(x.Key, x.Total, x.Input, x.Output));
    }

    private static async Task<IReadOnlyList<AiUsageBreakdown>> GetBreakdownByModelAsync(
        IQueryable<AiUsage> query,
        CancellationToken cancellationToken) {
        var byModelRaw = await query.AsNoTracking()
            .GroupBy(x => x.Model)
            .Select(group => new {
                group.Key,
                Total = group.Sum(x => (long)x.TotalTokens),
                Input = group.Sum(x => (long)x.InputTokens),
                Output = group.Sum(x => (long)x.OutputTokens),
            })
            .OrderByDescending(x => x.Total)
            .ToListAsync(cancellationToken);

        return byModelRaw
            .ConvertAll(x => new AiUsageBreakdown(x.Key, x.Total, x.Input, x.Output));
    }

    private async Task<IReadOnlyList<AiUsageUserSummary>> GetBreakdownByUserAsync(
        IQueryable<AiUsage> query,
        CancellationToken cancellationToken) {
        var byUserRaw = await query.AsNoTracking()
            .Join(
                context.Users.AsNoTracking(),
                usage => usage.UserId,
                user => user.Id,
                (usage, user) => new { usage, user.Id, user.Email })
            .GroupBy(x => new { x.Id, x.Email })
            .Select(group => new {
                group.Key.Id,
                group.Key.Email,
                Total = group.Sum(x => (long)x.usage.TotalTokens),
                Input = group.Sum(x => (long)x.usage.InputTokens),
                Output = group.Sum(x => (long)x.usage.OutputTokens),
            })
            .OrderByDescending(x => x.Total)
            .ToListAsync(cancellationToken);

        return byUserRaw
            .ConvertAll(x => new AiUsageUserSummary(new UserId(x.Id), x.Email, x.Total, x.Input, x.Output));
    }

    public async Task<AiUsageTotals> GetUserTotalsAsync(
        UserId userId,
        DateTime fromUtc,
        DateTime toUtc,
        bool isTrial,
        CancellationToken cancellationToken = default) {
        AiUsageTotals? totals = await context.AiUsages
            .AsNoTracking()
            .Where(x => x.UserId == userId && x.CreatedOnUtc >= fromUtc && x.CreatedOnUtc < toUtc &&
                (x.IsTrial == null || x.IsTrial == isTrial))
            .GroupBy(_ => 1)
            .Select(group => new AiUsageTotals(
                group.Sum(x => (long)x.InputTokens),
                group.Sum(x => (long)x.OutputTokens)))
            .FirstOrDefaultAsync(cancellationToken);

        return totals ?? new AiUsageTotals(0, 0);
    }

    private sealed record AiUsageTotalsRow(long TotalTokens, long InputTokens, long OutputTokens);
}
