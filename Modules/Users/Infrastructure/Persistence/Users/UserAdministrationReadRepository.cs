using FoodDiary.Modules.Users.PersistenceModel;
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
    private static readonly Func<User, UserAdminReadModel> ToAdminReadModel = UserAdministrationQuery.Projection.Compile();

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
        IQueryable<User> filteredQuery = UserAdministrationQuery.FilterAccounts(users.AsNoTracking(), search, status, filter);
        int total = await filteredQuery.CountAsync(cancellationToken);
        List<UserId> pageIds = await UserAdministrationQuery.OrderAccounts(filteredQuery, filter.Sort)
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
}
