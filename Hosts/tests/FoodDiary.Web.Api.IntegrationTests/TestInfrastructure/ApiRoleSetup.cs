using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Runtime.Persistence;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

[ExcludeFromCodeCoverage]
internal static class ApiRoleSetup {
    internal static Task SetAdminAsync(IServiceProvider services, UserId userId, bool enabled = true) =>
        CommitAsync(services, roles => enabled
            ? roles.EnsureRoleAsync(userId, RoleNames.Admin)
            : roles.RemoveRoleAsync(userId, RoleNames.Admin));

    internal static Task GrantPremiumAsync(IServiceProvider services, UserId userId, DateTime endsAtUtc) =>
        CommitAsync(services, async roles => {
            await roles.EnsureRoleAsync(userId, RoleNames.Premium);
            await roles.SetPremiumAccessEndAsync(userId, endsAtUtc);
        });

    private static async Task CommitAsync(IServiceProvider services, Func<IUserRoleMembershipService, Task> change) {
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        // Users joins the shared transaction. Commit before the next HTTP request opens its own scope.
        SharedPersistenceDbContext shared = scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>();
        await using IDbContextTransaction transaction = await shared.Database.BeginTransactionAsync();
        await change(scope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>());
        await transaction.CommitAsync();
    }
}
