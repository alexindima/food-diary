using FoodDiary.Modules.Users.PersistenceModel;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed class UserAdministrationReadRepository(DbSet<User> users, DbSet<UserRole> userRoles, Func<CancellationToken, Task>? synchronizeTransactionAsync = null) : IUserAdminReadModelRepository {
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

    public async Task<UserAdminReadModel?> GetByIdIncludingDeletedReadModelAsync(
        UserId id,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await users.AsNoTracking()
            .Where(user => user.Id == id && user.Id != SystemContentOwner.Id)
            .AsSingleQuery()
            .Select(UserAdministrationQuery.Projection)
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<UserAdminReadModel> RecentUsers)>
        GetAdminDashboardSummaryReadModelsAsync(int recentLimit, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        var userCounts = await users.AsNoTracking()
            .Where(user => user.Id != SystemContentOwner.Id)
            .GroupBy(_ => 1)
            .Select(group => new {
                TotalUsers = group.Count(),
                ActiveUsers = group.Count(u => u.IsActive && u.DeletedAt == null),
                DeletedUsers = group.Count(u => u.DeletedAt != null),
            })
            .SingleOrDefaultAsync(cancellationToken);

        int premiumUsers = await userRoles.AsNoTracking()
            .Where(ur => ur.UserId != SystemContentOwner.Id && ur.Role.Name == RoleNames.Premium)
            .Select(ur => ur.UserId)
            .Distinct()
            .CountAsync(cancellationToken);

        List<UserAdminReadModel> recentUsers = recentLimit == 0
            ? []
            : await users.AsNoTracking()
                .Where(user => user.Id != SystemContentOwner.Id && user.DeletedAt == null)
                .OrderByDescending(user => user.CreatedOnUtc)
                .ThenBy(user => user.Id)
                .Take(recentLimit)
                .AsSingleQuery()
                .Select(UserAdministrationQuery.Projection)
                .ToListAsync(cancellationToken);

        return (
            userCounts?.TotalUsers ?? 0,
            userCounts?.ActiveUsers ?? 0,
            premiumUsers,
            userCounts?.DeletedUsers ?? 0,
            recentUsers);
    }
}
