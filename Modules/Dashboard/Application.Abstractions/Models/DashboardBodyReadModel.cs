using FoodDiary.Modules.Dashboard.Contracts.Models;

namespace FoodDiary.Modules.Dashboard.Application.Abstractions.Models;

public sealed record DashboardBodyReadModel(
    IReadOnlyList<DashboardWeightPointReadModel> LatestWeightEntries,
    IReadOnlyList<DashboardWaistPointReadModel> LatestWaistEntries,
    IReadOnlyList<DashboardWeightSummaryReadModel> WeightTrend,
    IReadOnlyList<DashboardWaistSummaryReadModel> WaistTrend,
    int HydrationTotalMl,
    DashboardHydrationHistoryModel? HydrationHistory = null) {
    // Ordered, unrounded observations through the selected day. Empty is distinct from a skipped read.
    public IReadOnlyList<DashboardWeightPointReadModel>? AnalysisWeights { get; init; }
}
