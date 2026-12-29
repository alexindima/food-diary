using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.IntegrationTests.Integration;

[ExcludeFromCodeCoverage]
public sealed class UserAssistantAccessServiceTests {
    [Theory]
    [InlineData(PrivacyNoticeVersions.Current, false)]
    [InlineData(PrivacyNoticeVersions.LegacyUnversioned, false)]
    [InlineData(null, false)]
    [InlineData("unrelated-notice", false)]
    [InlineData(PrivacyNoticeVersions.Current, true)]
    [InlineData(PrivacyNoticeVersions.LegacyUnversioned, true)]
    [InlineData(null, true)]
    public async Task ReadAsync_AgreesWithDomainAndPrivacyReaderOnPersistedAiConsent(string? version, bool revoked) {
        await using var context = new UsersDbContext(new DbContextOptionsBuilder<UsersDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N")).Options);
        var grantedAt = new DateTime(2026, 12, 29, 10, 0, 0, DateTimeKind.Utc);
        var user = User.Create("assistant-consent@example.test", "hash");
        user.StartPremiumTrial(grantedAt, TimeSpan.FromDays(7));
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, grantedAt);
        user.RecordPrivacyConsent(PrivacyConsentPurpose.AiProcessing, granted: true, PrivacyNoticeVersions.Current, grantedAt);
        context.Users.Add(user);
        // Reproduce stored notices that the current grant command no longer accepts.
        context.Entry(user).Property(row => row.AiConsentNoticeVersion).CurrentValue = version;
        if (revoked) {
            user.RevokeAiConsent();
        }
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new UserAssistantAccessService(context, transactions: null!, TimeProvider.System);
        UserAssistantAccess? access = await reader.ReadAsync(user.Id, CancellationToken.None);
        UserPrivacyStateModel? privacy = await new UserPrivacyStateReader(context).GetAsync(user.Id, CancellationToken.None);

        Assert.NotNull(access);
        Assert.NotNull(privacy);
        Assert.Equal(grantedAt, access.HealthAcceptedAt);
        Assert.Equal(user.HasCurrentAiConsent() ? grantedAt : (DateTime?)null, access.AiAcceptedAt);
        Assert.Equal(privacy.AiAcceptedAtUtc, access.AiAcceptedAt);
        Assert.Equal(user.HasCurrentAiConsent(), access.Eligible(grantedAt.AddHours(1)));
        Assert.Empty(context.ChangeTracker.Entries());
    }
}
