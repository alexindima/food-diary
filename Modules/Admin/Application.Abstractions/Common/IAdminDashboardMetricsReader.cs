using FoodDiary.Modules.Admin.Application.Abstractions.Models;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminDashboardMetricsReader {
    Task<AdminDashboardMetrics> GetAsync(DateTime fromUtc, DateTime toUtc, bool monthly, CancellationToken cancellationToken);

    /// <summary>Counts registrations in a half-open UTC range, excluding accounts provisioned by Admin MCP for QA.</summary>
    Task<int> CountRegistrationsAsync(DateTime fromUtc, DateTime toUtc, CancellationToken cancellationToken);

    Task<AdminRegistrationConversionCounts> GetRegistrationConversionAsync(
        DateTime fromUtc, DateTime toUtc, DateTime observedAtUtc, CancellationToken cancellationToken);
}
