using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Queries.GetAiUsageSummary;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Application.Queries.GetAiUsageSummary;

public sealed class GetAiUsageSummaryQueryHandler(
    IAiUsageQuery usageRepository,
    IReadSnapshotExecutor snapshots) : IRequestHandler<GetAiUsageSummaryQuery, AiUsageSummary> {
    public Task<AiUsageSummary> Handle(GetAiUsageSummaryQuery request, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(AiUsageReportBudget.Snapshot,
            token => usageRepository.GetSummaryAsync(request.FromUtc, request.ToUtc, token), cancellationToken);
}
