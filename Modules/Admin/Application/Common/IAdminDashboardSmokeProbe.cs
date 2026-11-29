using FoodDiary.Modules.Admin.Contracts.Models;

namespace FoodDiary.Modules.Admin.Application.Common;

public interface IAdminDashboardSmokeProbe {
    Guid UserId { get; }

    Task<AdminDashboardSmokeResult> RunAsync(CancellationToken cancellationToken);
}
