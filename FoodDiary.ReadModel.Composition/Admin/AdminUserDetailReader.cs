using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.PersistenceModel;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Admin;

public sealed class AdminUserDetailReader(
    ICompositionReadContext context,
    IReadSnapshotExecutor snapshots,
    IAdminUserPremiumAccessReader premiumAccess,
    IAdminUserDiaryActivityReader diaryActivity) : IAdminUserDetailReader {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(10), MaximumQueries: 5);

    public Task<AdminUserDetail?> GetAsync(UserId userId, DateTime nowUtc, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadDetailAsync(userId, nowUtc, token), cancellationToken);

    private async Task<AdminUserDetail?> ReadDetailAsync(UserId userId, DateTime nowUtc, CancellationToken cancellationToken) {
        UserAdminReadModel? user = await context.Users.AsNoTracking()
            .Where(account => account.Id == userId && account.Id != SystemContentOwner.Id)
            .AsSingleQuery()
            .Select(UserAdministrationQuery.Projection)
            .SingleOrDefaultAsync(cancellationToken);
        if (user is null) {
            return null;
        }

        string? timeZoneId = await context.Users.AsNoTracking()
            .Where(account => account.Id == userId)
            .Select(account => account.Preferences.TimeZoneId)
            .SingleAsync(cancellationToken);
        DateOnly today = UserCalendar.DateAt(nowUtc, timeZoneId);
        var lastDay = today.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var weight = await context.WeightEntries.AsNoTracking()
            .Where(entry => entry.UserId == userId && entry.Date <= lastDay)
            .OrderByDescending(entry => entry.Date)
            .ThenByDescending(entry => entry.CreatedOnUtc)
            .ThenByDescending(entry => entry.Id)
            .Select(entry => new { entry.WeightKg, entry.Date })
            .FirstOrDefaultAsync(cancellationToken);

        IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel> access =
            await premiumAccess.GetByUserIdsAsync([userId], cancellationToken);
        AdminUserDiaryActivity activity = await diaryActivity.GetAsync(userId, cancellationToken);
        return new AdminUserDetail(user, access, weight?.WeightKg, weight?.Date, activity);
    }
}
