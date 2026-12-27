using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.PersistenceModel;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Admin;

public sealed class AdminUserPageReader(
    ICompositionReadContext context, IReadSnapshotExecutor snapshots, IAdminUserPremiumAccessReader premiumAccess) : IAdminUserPageReader {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(10), MaximumQueries: 3);

    public Task<AdminUserPage> GetPageAsync(AdminUserPageRequest request, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadPageAsync(request, token), cancellationToken);

    private async Task<AdminUserPage> ReadPageAsync(AdminUserPageRequest request, CancellationToken cancellationToken) {
        IQueryable<User> accounts = UserAdministrationQuery.FilterAccounts(
            context.Users.AsNoTracking(), request.Search, request.Status, request.Filter);
        if (request.Feedback is { } feedback) {
            accounts = AdminUserDiaryActivityReader.WithFeedbackActivity(context, accounts, feedback);
        }
        if (request.ExpiredTrialWithoutSubscriptionOnly) {
            accounts = AdminUserPremiumAccessReader.WithExpiredTrialWithoutSubscription(context, accounts, request.NowUtc);
        }

        int total = await accounts.AsNoTracking().CountAsync(cancellationToken);
        long offset = (long)(request.Page - 1) * request.Limit;
        if (offset >= total) {
            return new AdminUserPage([], total, new Dictionary<UserId, AdminUserPremiumAccessReadModel>());
        }

        List<UserAdminReadModel> items = await UserAdministrationQuery.OrderAccounts(accounts.AsNoTracking(), request.Filter.Sort)
            .ThenBy(user => user.Id)
            .AsNoTracking()
            .Skip((int)offset)
            .Take(request.Limit)
            .AsSingleQuery()
            .Select(UserAdministrationQuery.Projection)
            .ToListAsync(cancellationToken);
        IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel> access = await premiumAccess.GetByUserIdsAsync(
            [.. items.Select(user => new UserId(user.Id))], cancellationToken);
        return new AdminUserPage(items, total, access);
    }
}
