using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

internal sealed class UserAnalysisAccessService(UsersDbContext context, IModuleTransactionCoordinator transactions)
    : IUserAnalysisAccess {
    public async Task<UserAnalysisAccess?> LockAsync(UserId userId, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(transactions.CurrentTransaction ??
            throw new InvalidOperationException("Analysis requires an owner transaction."), cancellationToken);
        _ = await context.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Users" WHERE "Id" = {userId.Value} FOR UPDATE
            """).ToArrayAsync(cancellationToken);

        return await context.Users.AsNoTracking()
            .Where(user => user.Id == userId && user.IsActive && user.DeletedAt == null &&
                user.WeeklyAnalysisConsentId.HasValue && user.WeeklyAnalysisAcceptedAtUtc.HasValue &&
                user.WeeklyAnalysisNoticeVersion == PrivacyNoticeVersions.WeeklyNutritionAnalysis &&
                user.HealthConsentAcceptedAtUtc.HasValue && user.HealthConsentNoticeVersion == PrivacyNoticeVersions.Current &&
                user.AiConsentAcceptedAt.HasValue && (user.AiConsentNoticeVersion == PrivacyNoticeVersions.Current ||
                    (PrivacyNoticeVersions.Current == PrivacyNoticeVersions.LegacyCompatibleAiNotice &&
                        (user.AiConsentNoticeVersion == null || user.AiConsentNoticeVersion == PrivacyNoticeVersions.LegacyUnversioned))))
            .Select(user => new UserAnalysisAccess(user.WeeklyAnalysisConsentId!.Value,
                user.WeeklyAnalysisAcceptedAtUtc!.Value, user.WeeklyAnalysisNoticeVersion!, user.Preferences.Language ?? "en",
                user.Preferences.TimeZoneId, user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<AnalysisCoverage>> ReadCoverageAsync(UserId userId, Guid consentId,
        DateTime fromUtc, DateTime untilUtc, CancellationToken cancellationToken) {
        const int maxChanges = 128;
        List<AnalysisCoverage> rows = await context.WeeklyAnalysisWindows.AsNoTracking()
            .Where(item => item.UserId == userId && item.ConsentId == consentId &&
                item.FromUtc < untilUtc && (item.UntilUtc == null || item.UntilUtc >= fromUtc))
            .OrderBy(item => item.FromUtc).ThenBy(item => item.Id)
            .Select(item => new AnalysisCoverage(item.FromUtc, item.UntilUtc, item.TimeZoneId,
                item.TrialStartUtc, item.HasPremiumRole, item.PremiumEndsAtUtc, item.ManualEndsAtUtc))
            .Take(maxChanges + 1).ToListAsync(cancellationToken);
        if (rows.Count > maxChanges) {
            throw new InvalidOperationException("Too many analysis access changes in the requested interval.");
        }
        return rows;
    }
}
