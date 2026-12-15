using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Queries.GetAiUsageForUser;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Application.Queries.GetAiUsageForUser;

public sealed class GetAiUsageForUserQueryHandler(
    IAiUsageQuery usageRepository,
    IReadSnapshotExecutor snapshots) : IRequestHandler<GetAiUsageForUserQuery, AiUsageSummary> {
    public Task<AiUsageSummary> Handle(GetAiUsageForUserQuery request, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(AiUsageReportBudget.Snapshot,
            token => usageRepository.GetSummaryForUserAsync(request.FromUtc, request.ToUtc, request.UserId, token), cancellationToken);
}
