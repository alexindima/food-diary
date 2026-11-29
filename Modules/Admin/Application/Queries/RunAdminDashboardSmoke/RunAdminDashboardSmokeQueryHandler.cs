using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Common;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.RunAdminDashboardSmoke;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.RunAdminDashboardSmoke;

public sealed class RunAdminDashboardSmokeQueryHandler(
    IUserSessionPrincipalReader principals,
    TimeProvider clock,
    IAdminDashboardSmokeProbe? probe = null) : IRequestHandler<RunAdminDashboardSmokeQuery, AdminDashboardSmokeResult> {
    public async Task<AdminDashboardSmokeResult> Handle(RunAdminDashboardSmokeQuery request, CancellationToken cancellationToken) {
        if (probe is null) {
            return AdminDashboardSmokeResult.NotRun(enabled: false);
        }

        Result<UserSessionPrincipalModel> account = await principals.GetCurrentAsync(new UserId(probe.UserId), clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (account.IsFailure || account.Value.MustChangePassword ||
            account.Value.Roles.Any(role => !string.Equals(role, RoleNames.Premium, StringComparison.Ordinal))) {
            return AdminDashboardSmokeResult.NotRun(enabled: true, AdminDashboardSmokeOutcome.AccountRejected);
        }

        return await probe.RunAsync(cancellationToken);
    }
}
