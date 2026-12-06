using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed class UserAdministrationReadRepository(DbSet<User> users, DbSet<UserRole> userRoles, Func<CancellationToken, Task>? synchronizeTransactionAsync = null) : IUserAdminReadRepository, IUserAdminReadModelRepository {
    private const string LikeEscapeCharacter = "\\";

    public async Task<UserAdministrationStateModel?> GetAdministrationStateAsync(UserId? id, string? email, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        IQueryable<User> candidates = users.AsNoTracking().Where(user => user.Id != SystemContentOwner.Id && user.DeletedAt == null);
        if (id is { } userId) {
            candidates = candidates.Where(user => user.Id == userId);
        } else if (!string.IsNullOrWhiteSpace(email)) {
            string normalizedEmail = email.Trim().ToLowerInvariant();
            candidates = candidates.Where(user => user.Email == normalizedEmail);
        } else {
            return null;
        }

        var state = await candidates.Select(user => new {
            user.Id,
            user.Email,
            user.IsActive,
            IsOwner = user.UserRoles.Any(membership => membership.Role.Name == RoleNames.Owner),
            user.SecurityVersion,
            user.ManualPremiumEndsAtUtc,
            HasAssignedPremium = user.UserRoles.Any(membership => membership.Role.Name == RoleNames.Premium),
            user.PremiumAccessEndsAtUtc,
        }).SingleOrDefaultAsync(cancellationToken);
        return state is null ? null : new UserAdministrationStateModel(
            state.Id, state.Email, state.IsActive, state.IsOwner, state.SecurityVersion, state.ManualPremiumEndsAtUtc,
            state.HasAssignedPremium, state.PremiumAccessEndsAtUtc);
    }

    public async Task<UserManualPremiumGrantModel?> GetManualPremiumGrantAsync(UserId id, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await users.AsNoTracking()
            .Where(user => user.Id == id && user.Id != SystemContentOwner.Id && user.DeletedAt == null)
            .Select(user => new UserManualPremiumGrantModel(user.ManualPremiumEndsAtUtc, user.ManualPremiumReason))
            .SingleOrDefaultAsync(cancellationToken);
    }

    private IQueryable<User> UsersWithRoles() =>
        users
            .Where(user => user.Id != SystemContentOwner.Id)
            .AsSplitQuery()
            .Include(u => u.Activity)
            .Include(u => u.UserRoles)
            .ThenInclude(ur => ur.Role);

    public async Task<UserAdminReadModel?> GetByIdIncludingDeletedReadModelAsync(
        UserId id,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        User? user = await UsersWithRoles()
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
        return user is null ? null : ToAdminReadModel(user);
    }

    public async Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(
        string? search,
        int page,
        int limit,
        bool includeDeleted,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        UserAccountStatusFilter status = includeDeleted ? UserAccountStatusFilter.All : UserAccountStatusFilter.Active;
        return await GetPagedAsync(search, page, limit, status, cancellationToken);
    }

    public async Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(
        string? search,
        int page,
        int limit,
        UserAccountStatusFilter status,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await GetFilteredPageAsync(search, page, limit, status, new UserAdministrationFilter(), cancellationToken);
    }

    public async Task<(IReadOnlyList<UserAdminReadModel> Items, int TotalItems)> GetFilteredPagedReadModelsAsync(
        string? search, int page, int limit, UserAccountStatusFilter status,
        UserAdministrationFilter filter, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        (IReadOnlyList<User> items, int totalItems) = await GetFilteredPageAsync(search, page, limit, status, filter, cancellationToken);
        return ([.. items.Select(ToAdminReadModel)], totalItems);
    }

    private async Task<(IReadOnlyList<User> Items, int TotalItems)> GetFilteredPageAsync(
        string? search, int page, int limit, UserAccountStatusFilter status,
        UserAdministrationFilter filter, CancellationToken cancellationToken) {
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);
        IQueryable<User> filteredQuery = users.AsNoTracking().Where(user => user.Id != SystemContentOwner.Id);
        if (filter.IncludedUserIds is { } includedUserIds) {
            filteredQuery = filteredQuery.Where(user => includedUserIds.Contains(user.Id));
        }
        if (filter.RegisteredFrom is { } registeredFrom) {
            var start = registeredFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.CreatedOnUtc >= start);
        }
        if (filter.RegisteredTo is { } registeredTo) {
            var end = registeredTo.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.CreatedOnUtc <= end);
        }
        if (filter.LastLoginFrom is { } loginFrom) {
            var start = loginFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.LastLoginAtUtc >= start);
        }
        if (filter.LastLoginTo is { } loginTo) {
            var end = loginTo.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.LastLoginAtUtc <= end);
        }
        if (filter.LastActiveFrom is { } activeFrom) {
            var start = activeFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.Activity != null && user.Activity.LastActiveAtUtc >= start);
        }
        if (filter.LastActiveTo is { } activeTo) {
            var end = activeTo.ToDateTime(TimeOnly.MaxValue, DateTimeKind.Utc);
            filteredQuery = filteredQuery.Where(user => user.Activity != null && user.Activity.LastActiveAtUtc <= end);
        }
        if (filter.EmailConfirmed is { } confirmed) {
            filteredQuery = filteredQuery.Where(user => user.IsEmailConfirmed == confirmed);
        }
        if (!string.IsNullOrWhiteSpace(filter.Role)) {
            string role = filter.Role.Trim();
            filteredQuery = filteredQuery.Where(user => user.UserRoles.Any(membership => membership.Role.Name == role));
        }

        filteredQuery = status switch {
            UserAccountStatusFilter.Active => filteredQuery.Where(u => u.IsActive && u.DeletedAt == null),
            UserAccountStatusFilter.Inactive => filteredQuery.Where(u => !u.IsActive && u.DeletedAt == null),
            UserAccountStatusFilter.Deleted => filteredQuery.Where(u => u.DeletedAt != null),
            _ => filteredQuery,
        };

        if (!string.IsNullOrWhiteSpace(search)) {
            string term = $"%{EscapeLikePattern(search.Trim())}%";
            filteredQuery = filteredQuery.Where(u =>
                (u.Email != null && EF.Functions.ILike(u.Email, term, LikeEscapeCharacter)) ||
                EF.Functions.ILike(u.Username ?? string.Empty, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(u.FirstName ?? string.Empty, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(u.LastName ?? string.Empty, term, LikeEscapeCharacter));
        }

        int total = await filteredQuery.CountAsync(cancellationToken);
        List<UserId> pageIds = await OrderAccounts(filteredQuery, filter.Sort)
            .ThenBy(u => u.Id)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .Select(u => u.Id)
            .ToListAsync(cancellationToken);

        if (pageIds.Count == 0) {
            return ([], total);
        }

        Dictionary<UserId, User> usersById = await UsersWithRoles()
            .AsNoTracking()
            .Where(u => pageIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, cancellationToken);

        List<User> items = pageIds.ConvertAll(id => usersById[id]);

        return (items, total);
    }

    private static IOrderedQueryable<User> OrderAccounts(IQueryable<User> query, UserAdministrationSort sort) => sort switch {
        UserAdministrationSort.RegisteredAscending => query.OrderBy(user => user.CreatedOnUtc),
        UserAdministrationSort.EmailAscending => query.OrderBy(user => user.Email == null).ThenBy(user => user.Email),
        UserAdministrationSort.EmailDescending => query.OrderBy(user => user.Email == null).ThenByDescending(user => user.Email),
        UserAdministrationSort.LastLoginAscending => query.OrderBy(user => user.LastLoginAtUtc == null).ThenBy(user => user.LastLoginAtUtc),
        UserAdministrationSort.LastLoginDescending => query.OrderBy(user => user.LastLoginAtUtc == null).ThenByDescending(user => user.LastLoginAtUtc),
        UserAdministrationSort.LastActiveAscending => query.OrderBy(user => user.Activity == null).ThenBy(user => user.Activity!.LastActiveAtUtc),
        UserAdministrationSort.LastActiveDescending => query.OrderBy(user => user.Activity == null).ThenByDescending(user => user.Activity!.LastActiveAtUtc),
        _ => query.OrderByDescending(user => user.CreatedOnUtc),
    };

    public async Task<(IReadOnlyList<UserAdminReadModel> Items, int TotalItems)> GetPagedReadModelsAsync(
        string? search,
        int page,
        int limit,
        UserAccountStatusFilter status,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        (IReadOnlyList<User> items, int totalItems) = await GetPagedAsync(
            search,
            page,
            limit,
            status,
            cancellationToken);

        return ([.. items.Select(ToAdminReadModel)], totalItems);
    }

    public async Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)>
        GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        var userCounts = await users
            .Where(user => user.Id != SystemContentOwner.Id)
            .GroupBy(_ => 1)
            .Select(group => new {
                TotalUsers = group.Count(),
                ActiveUsers = group.Count(u => u.IsActive && u.DeletedAt == null),
                DeletedUsers = group.Count(u => u.DeletedAt != null),
            })
            .SingleOrDefaultAsync(cancellationToken);

        int premiumUsers = await userRoles
            .Where(ur => ur.UserId != SystemContentOwner.Id && ur.Role.Name == RoleNames.Premium)
            .Select(ur => ur.UserId)
            .Distinct()
            .CountAsync(cancellationToken);

        List<User> recentUsers = await UsersWithRoles()
            .AsNoTracking()
            .Where(u => u.DeletedAt == null)
            .OrderByDescending(u => u.CreatedOnUtc)
            .Take(recentLimit)
            .ToListAsync(cancellationToken);

        return (
            userCounts?.TotalUsers ?? 0,
            userCounts?.ActiveUsers ?? 0,
            premiumUsers,
            userCounts?.DeletedUsers ?? 0,
            recentUsers);
    }

    public async Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<UserAdminReadModel> RecentUsers)>
        GetAdminDashboardSummaryReadModelsAsync(int recentLimit, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        (int totalUsers, int activeUsers, int premiumUsers, int deletedUsers, IReadOnlyList<User> recentUsers) =
            await GetAdminDashboardSummaryAsync(recentLimit, cancellationToken);

        return (totalUsers, activeUsers, premiumUsers, deletedUsers, [.. recentUsers.Select(ToAdminReadModel)]);
    }

    private static string EscapeLikePattern(string value) {
        return value
            .Replace("\\", @"\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
    }

    private static UserAdminReadModel ToAdminReadModel(User user) =>
        new(
            user.Id.Value,
            user.Email,
            user.HasPassword,
            user.Username,
            user.FirstName,
            user.LastName,
            user.NutritionProfile.BirthDate,
            user.NutritionProfile.Gender,
            user.NutritionProfile.WeightKg,
            user.NutritionProfile.DesiredWeightKg,
            user.NutritionProfile.DesiredWaistCm,
            user.NutritionProfile.HeightCm,
            user.NutritionProfile.ActivityLevel.ToString(),
            user.NutritionProfile.DailyCalorieTarget,
            user.NutritionProfile.ProteinTarget,
            user.NutritionProfile.FatTarget,
            user.NutritionProfile.CarbTarget,
            user.NutritionProfile.FiberTarget,
            user.NutritionProfile.StepGoal,
            user.NutritionProfile.WaterGoal,
            user.NutritionProfile.HydrationGoal,
            user.NutritionProfile.CalorieCyclingEnabled,
            user.NutritionProfile.MondayCalories,
            user.NutritionProfile.TuesdayCalories,
            user.NutritionProfile.WednesdayCalories,
            user.NutritionProfile.ThursdayCalories,
            user.NutritionProfile.FridayCalories,
            user.NutritionProfile.SaturdayCalories,
            user.NutritionProfile.SundayCalories,
            user.ProfileImage,
            user.ProfileImageAssetId?.Value,
            user.Preferences.DashboardLayoutJson,
            user.Preferences.Language,
            user.Preferences.Theme,
            user.Preferences.UiStyle,
            user.Preferences.PushNotificationsEnabled,
            user.Preferences.FastingPushNotificationsEnabled,
            user.Preferences.SocialPushNotificationsEnabled,
            user.Preferences.FastingCheckInReminderHours,
            user.Preferences.FastingCheckInFollowUpReminderHours,
            user.TelegramUserId,
            user.IsActive,
            user.IsEmailConfirmed,
            user.CreatedOnUtc,
            user.DeletedAt,
            user.LastLoginAtUtc,
            [.. user.GetRoleNames()],
            user.AiInputTokenLimit,
            user.AiOutputTokenLimit,
            user.AiConsentAcceptedAt,
            user.MustChangePassword,
            user.Activity == null ? null : user.Activity.LastActiveAtUtc);
}
