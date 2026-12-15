using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Ai.Application.Services;

internal static class AiUsageReportBudget {
    // Total, daily, operation, model and user aggregates must describe the same commits.
    public static ReadSnapshotBudget Snapshot { get; } = new(TimeSpan.FromSeconds(30), MaximumQueries: 5);
}
