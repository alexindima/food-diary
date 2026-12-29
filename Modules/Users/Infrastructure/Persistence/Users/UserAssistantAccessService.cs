using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

internal sealed class UserAssistantAccessService(UsersDbContext context, IModuleTransactionCoordinator transactions,
    TimeProvider clock) : IUserAssistantAccess {
    public async Task<UserAssistantAccess?> LockAsync(UserId owner, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(transactions.CurrentTransaction ??
            throw new InvalidOperationException("An assistant operation requires an owner transaction."), cancellationToken);
        _ = await context.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Users" WHERE "Id" = {owner.Value} FOR UPDATE
            """).ToArrayAsync(cancellationToken);
        return await ReadAsync(owner, cancellationToken);
    }

    public Task<UserAssistantAccess?> ReadAsync(UserId owner, CancellationToken cancellationToken) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        return context.Users.AsNoTracking().Where(user => user.Id == owner && user.DeletedAt == null && user.IsActive)
            .Select(user => new UserAssistantAccess(user.Preferences.TimeZoneId,
                user.AiConsentNoticeVersion == PrivacyNoticeVersions.Current ||
                    (PrivacyNoticeVersions.Current == PrivacyNoticeVersions.LegacyCompatibleAiNotice &&
                        (user.AiConsentNoticeVersion == null || user.AiConsentNoticeVersion == PrivacyNoticeVersions.LegacyUnversioned))
                    ? user.AiConsentAcceptedAt : null,
                user.HealthConsentNoticeVersion == PrivacyNoticeVersions.Current ? user.HealthConsentAcceptedAtUtc : null,
                user.ManualPremiumEndsAtUtc > now || (user.UserRoles.Any(role => role.Role.Name == RoleNames.Premium) &&
                    (user.PremiumAccessEndsAtUtc == null || user.PremiumAccessEndsAtUtc > now)),
                user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc, user.Preferences.Language))
            .SingleOrDefaultAsync(cancellationToken);
    }
}
