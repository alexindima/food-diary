using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

using FoodDiary.Modules.Ai.Application.Abstractions.Models;
using FoodDiary.Modules.Ai.Application.Services;

namespace FoodDiary.Modules.Ai.Application.Queries.GetUserAiUsageSummary;

public sealed class GetUserAiUsageSummaryQueryHandler(
    IUserAiProfileReadService userProfileReadService,
    IAiUsageQuery aiUsageRepository,
    IAiQuotaBalanceQuery quotaBalances,
    IReadSnapshotExecutor snapshots,
    TimeProvider dateTimeProvider)
    : IQueryHandler<GetUserAiUsageSummaryQuery, Result<UserAiUsageModel>> {
    // The profile, ledger and optional pre-ledger usage must share one read boundary.
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(10), MaximumQueries: 3);

    public async Task<Result<UserAiUsageModel>> Handle(
        GetUserAiUsageSummaryQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            query.UserId,
            Errors.Validation.Invalid(nameof(query.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<UserAiUsageModel>(userIdResult);
        }

        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadUsageAsync(userIdResult.Value, token), cancellationToken);
    }

    private async Task<Result<UserAiUsageModel>> ReadUsageAsync(UserId userId, CancellationToken cancellationToken) {
        Result<UserAiProfileModel> contextResult = await userProfileReadService.GetAiProfileAsync(userId, cancellationToken);
        if (contextResult.IsFailure) {
            return Result.Failure<UserAiUsageModel>(contextResult.Error);
        }

        UserAiProfileModel context = contextResult.Value;
        DateTime asOfUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        var window = AiQuotaWindow.Resolve(context, asOfUtc);
        // The first reservation initializes the ledger from historical usage.
        AiUsageTotals totals = await quotaBalances.GetQuotaBalanceAsync(userId, window.ReservationKeyUtc, asOfUtc, cancellationToken)
            ?? await aiUsageRepository.GetUserTotalsAsync(userId, window.StartUtc, window.EndUtc, window.IsTrial, cancellationToken);

        return Result.Success(new UserAiUsageModel(
            window.InputLimit,
            window.OutputLimit,
            totals.InputTokens,
            totals.OutputTokens,
            window.EndUtc,
            totals.ReservedInputTokens,
            totals.ReservedOutputTokens,
            totals.EstimatedInputTokens,
            totals.EstimatedOutputTokens));
    }
}
