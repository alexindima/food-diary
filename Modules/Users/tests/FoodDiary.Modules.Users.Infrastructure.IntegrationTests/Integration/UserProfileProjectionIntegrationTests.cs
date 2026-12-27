using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Modules.Users.Infrastructure.Persistence;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;
using System.Data.Common;

namespace FoodDiary.Modules.Users.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class UserProfileProjectionIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task DashboardAccess_OnlyReusesTheActiveOwnerInOneReadSnapshot() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("dashboard-access@example.com", "hash");
        seed.Users.Add(user);
        await seed.SaveChangesAsync();
        var capture = new QueryCapture();
        var services = new ServiceCollection();
        services.AddPersistenceRuntime(new ConfigurationBuilder().Build());
        services.AddSingleton(Substitute.For<IDomainEventPublisher>());
        services.AddScoped<SharedPersistenceDbContext>(_ => new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString(), options => options.EnableRetryOnFailure(2, TimeSpan.Zero, errorCodesToAdd: null))
            .AddInterceptors(capture).Options));
        services.AddUsersModule();
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        UserProfileProjectionService service = scope.ServiceProvider.GetRequiredService<UserProfileProjectionService>();
        IReadSnapshotExecutor snapshots = scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>();
        var budget = new ReadSnapshotBudget(TimeSpan.FromSeconds(15), MaximumQueries: 8);
        var day = new DateOnly(2026, 12, 1);

        Guid? firstAttempt = null;
        await snapshots.ExecuteAsync(budget, async token => {
            Assert.NotNull(snapshots.CurrentSnapshotId);
            if (firstAttempt is not null) {
                Assert.NotEqual(firstAttempt, snapshots.CurrentSnapshotId);
                Assert.Equal("Authentication.InvalidToken", (await service.EnsureCanAccessAsync(user.Id, token))?.Code);
                return true;
            }
            firstAttempt = snapshots.CurrentSnapshotId;
            Success(await service.GetDashboardProfileAsync(user.Id, token, day, day));
            Assert.Single(capture.Commands);
            user.Deactivate();
            await seed.SaveChangesAsync(token);

            await snapshots.ExecuteAsync(budget, async nested => {
                Assert.Equal(firstAttempt, snapshots.CurrentSnapshotId);
                Assert.Null(await service.EnsureCanAccessAsync(user.Id, nested));
                return true;
            }, token);
            Assert.Null(await service.EnsureCanAccessAsync(user.Id, token));
            Assert.Null(await service.EnsureCanAccessAsync(user.Id, token));
            Assert.Single(capture.Commands);
            Assert.Equal("Authentication.InvalidToken", (await service.EnsureCanAccessAsync(UserId.New(), token))?.Code);
            Assert.Equal(2, capture.Commands.Count);
            throw new TimeoutException("Retry the read in a fresh snapshot after account deactivation.");
        });

        Assert.Null(snapshots.CurrentSnapshotId);
        Assert.Equal(3, capture.Commands.Count);
        Assert.Equal("Authentication.InvalidToken", (await service.EnsureCanAccessAsync(user.Id))?.Code);
        Assert.Equal(4, capture.Commands.Count);
    }

    [RequiresDockerFact]
    public async Task DietologistProfile_ReadsPersistedMailboxConfirmation() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"invitation-profile-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        var service = new UserProfileProjectionService(context.Users);
        Assert.False((await service.FindByIdAsync(user.Id, CancellationToken.None))!.IsEmailConfirmed);
        user.SetEmailConfirmed(isConfirmed: true);
        Assert.False((await service.FindByEmailAsync(user.Email!, CancellationToken.None))!.IsEmailConfirmed);
        await context.SaveChangesAsync();
        Assert.True((await service.FindByIdAsync(user.Id, CancellationToken.None))!.IsEmailConfirmed);
    }

    [RequiresDockerFact]
    public async Task TdeeProfile_OnlyEstimatesExpenditureAfterActivityIsSelected() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"tdee-activity-{Guid.NewGuid():N}@example.com", "hash");
        user.UpdatePersonalInfo(birthDate: new DateTime(1990, 3, 1, 0, 0, 0, DateTimeKind.Utc), gender: "M", weight: 80, height: 180);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        var service = new UserProfileProjectionService(context.Users);

        UserTdeeProfileModel initial = Success(await service.GetTdeeProfileAsync(user.Id, CancellationToken.None));
        Assert.NotNull(initial.Bmr);
        Assert.Null(initial.EstimatedTdee);

        user.UpdateActivity(ActivityLevel.Moderate);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        UserTdeeProfileModel selected = Success(await service.GetTdeeProfileAsync(user.Id, CancellationToken.None));
        Assert.Equal(initial.Bmr, selected.Bmr);
        Assert.Equal(User.CalculateEstimatedTdee(initial.Bmr, ActivityLevel.Moderate), selected.EstimatedTdee);
    }

    [RequiresDockerFact]
    public async Task TdeeProfile_UsesRecordedWeightWithoutPersistingItOnUser() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("tdee-recorded-weight@example.com", "hash");
        user.UpdatePersonalInfo(birthDate: new DateTime(1990, 3, 1, 0, 0, 0, DateTimeKind.Utc), gender: "M", height: 180);
        user.UpdateActivity(ActivityLevel.Light);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new UserProfileProjectionService(context.Users);

        UserTdeeProfileModel profile = Success(await service.GetTdeeProfileWithWeightAsync(user.Id, 80, CancellationToken.None));
        double? bmr = User.CalculateBmr(80, user.HeightCm, user.BirthDate, user.Gender);

        Assert.Multiple(
            () => Assert.Equal(80, profile.WeightKg),
            () => Assert.Equal(bmr, profile.Bmr),
            () => Assert.Equal(User.CalculateEstimatedTdee(bmr, user.ActivityLevel), profile.EstimatedTdee));
        Assert.Null(await context.Users.Where(candidate => candidate.Id == user.Id).Select(candidate => candidate.NutritionProfile.WeightKg).SingleAsync());
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task BillingProfile_RereadsPersistedRolesAndDeletionDespiteTrackedUser() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("billing-fresh-profile@example.com", "hash");
        Role premium = await context.Roles.FirstOrDefaultAsync(role => role.Name == RoleNames.Premium)
            ?? Role.Create(RoleNames.Premium);
        user.ReplaceRoles([premium]);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        var service = new UserProfileProjectionService(context.Users);
        UserBillingProfileModel? initial = await service.GetBillingProfileIncludingDeletedAsync(user.Id, CancellationToken.None);
        Assert.NotNull(initial);
        Assert.True(initial.HasPaidPremium);
        int trackedCount = context.ChangeTracker.Entries().Count();

        await context.UserRoles.Where(role => role.UserId == user.Id).ExecuteDeleteAsync();
        DateTime deletedAt = DateTime.UtcNow;
        await context.Users.Where(candidate => candidate.Id == user.Id)
            .ExecuteUpdateAsync(setters => setters.SetProperty(candidate => candidate.DeletedAt, deletedAt));
        UserBillingProfileModel? fresh = await service.GetBillingProfileIncludingDeletedAsync(user.Id, CancellationToken.None);

        Assert.NotNull(fresh);
        Assert.Multiple(
            () => Assert.False(fresh.HasPaidPremium),
            () => Assert.True(fresh.IsDeleted),
            () => Assert.True(user.HasRole(RoleNames.Premium)),
            () => Assert.Null(user.DeletedAt),
            () => Assert.Equal(trackedCount, context.ChangeTracker.Entries().Count()));
        Assert.Null(await service.GetBillingProfileIncludingDeletedAsync(UserId.New(), CancellationToken.None));
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PremiumExpiry_SessionBillingAndAiRespectOnlyTheRemainingSourcesAsync(bool overlappingGrants) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("timed-premium@example.com", "hash");
        Role premium = await context.Roles.FirstOrDefaultAsync(role => role.Name == RoleNames.Premium)
            ?? Role.Create(RoleNames.Premium);
        var start = new DateTime(2026, 7, 1, 12, 0, 0, DateTimeKind.Utc);
        DateTime paidEnd = start.AddDays(1);
        DateTime manualEnd = start.AddDays(2);
        DateTime trialEnd = start.AddDays(3);
        user.ReplaceRoles([premium]);
        user.SetPremiumAccessEnd(paidEnd);
        if (overlappingGrants) {
            user.SetManualPremiumGrant(manualEnd, "Independent grant");
            user.StartPremiumTrial(start, trialEnd - start);
        }
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var sessions = new UserSessionPrincipalReader(context.Users);
        foreach (DateTime instant in new[] { start, paidEnd, manualEnd, trialEnd }) {
            var profiles = new UserProfileProjectionService(context.Users, timeProvider: new ProfileClock(instant));
            UserBillingProfileModel? billing = await profiles.GetBillingProfileIncludingDeletedAsync(user.Id);
            UserSessionPrincipalModel session = Success(await sessions.GetCurrentAsync(user.Id, instant));
            UserAiProfileModel ai = Success(await profiles.GetAiProfileAsync(user.Id));
            Assert.NotNull(billing);
            Assert.Equal(paidEnd, billing.PremiumAccessEndsAtUtc);
            Assert.Equal(instant < paidEnd, billing.HasPaidPremium);
            Assert.Equal(instant < paidEnd || (overlappingGrants && instant < manualEnd), ai.HasAssignedPremium);
            bool hasTrial = ai.PremiumTrialStartedAtUtc <= instant && ai.PremiumTrialEndsAtUtc > instant;
            Assert.Equal(overlappingGrants && instant < trialEnd, hasTrial);
            Assert.Equal(ai.HasAssignedPremium || hasTrial, session.Roles.Contains(RoleNames.Premium, StringComparer.Ordinal));
            DateTime latest = overlappingGrants ? trialEnd : paidEnd;
            Assert.Equal(instant < latest ? latest : null, session.AccessTokenCapUtc);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ProfileClock(DateTime instant) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(instant);
    }

    [RequiresDockerFact]
    public async Task ConsumerProfiles_ProjectOnlyRequiredValues() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("feature-profiles@example.com", "hash");
        user.UpdatePersonalInfo(new UserPersonalInfoUpdate(
            BirthDate: new DateTime(1990, 3, 1, 0, 0, 0, DateTimeKind.Utc),
            Gender: "M",
            WeightKg: ProfileWeightKg.Create(80.25),
            HeightCm: ProfileHeightCm.Create(180.5)));
        user.AcceptAiConsent();
        user.SetTimeZone("Asia/Tbilisi");
        user.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2050, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: 2.4, DesiredWeightKg: DesiredWeightKg.FromOptional(71), DesiredWaistCm: null));
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new UserProfileProjectionService(context.Users);

        UserAiProfileModel ai = Success(await service.GetAiProfileAsync(user.Id, CancellationToken.None));
        UserHydrationProfileModel hydration = Success(await service.GetHydrationProfileAsync(user.Id, CancellationToken.None));
        UserTdeeProfileModel tdee = Success(await service.GetTdeeProfileAsync(user.Id, CancellationToken.None));
        UserWeeklyCheckInProfileModel weeklyCheckIn = Success(
            await service.GetWeeklyCheckInProfileAsync(user.Id, CancellationToken.None));
        UserDashboardProfileModel dashboard = Success(
            await service.GetDashboardProfileAsync(user.Id, CancellationToken.None));
        UserGamificationProfileModel gamification = Success(
            await service.GetGamificationProfileAsync(user.Id, CancellationToken.None));
        UserDietologistProfileModel dietologist = Success(
            await service.GetAccessibleProfileAsync(user.Id, CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(user.Id, ai.UserId),
            () => Assert.Equal(user.Language, ai.Language),
            () => Assert.Equal(user.AiInputTokenLimit, ai.InputTokenLimit),
            () => Assert.Equal(user.AiOutputTokenLimit, ai.OutputTokenLimit),
            () => Assert.True(ai.HasAcceptedAiConsent),
            () => Assert.Equal(user.HydrationGoal ?? user.WaterGoal, hydration.EffectiveWaterGoal),
            () => Assert.Equal(user.CalculateBmr(), tdee.Bmr),
            () => Assert.Equal(user.CalculateEstimatedTdee(), tdee.EstimatedTdee),
            () => Assert.Equal(80.25, tdee.WeightKg),
            () => Assert.Equal(user.DesiredWeightKg, tdee.DesiredWeightKg),
            () => Assert.Equal(user.DailyCalorieTarget, tdee.DailyCalorieTarget),
            () => Assert.Equal(user.DailyCalorieTarget, weeklyCheckIn.DailyCalorieTarget),
            () => Assert.Equal(user.Id.Value, dashboard.Id),
            () => Assert.Equal("Asia/Tbilisi", dashboard.TimeZoneId),
            () => Assert.Equal(2050, dashboard.GetCalorieTargetForDate(new DateOnly(2026, 9, 12))),
            () => Assert.Equal(user.DashboardLayoutJson, dashboard.DashboardLayoutJson),
            () => Assert.Equal(user.DailyCalorieTarget, dashboard.CalorieSchedule.GetTargetForDate(DateTime.UtcNow)),
            () => Assert.Equal(user.DailyCalorieTarget, gamification.CalorieSchedule.GetTargetForDate(DateTime.UtcNow)),
            () => Assert.Equal(user.Email, dietologist.Email),
            () => Assert.Equal(user.FirstName, dietologist.FirstName),
            () => Assert.False(dietologist.IsDietologist));
        Assert.NotNull(tdee.Bmr);
        Assert.Equal(180.5, await context.Users.Where(candidate => candidate.Id == user.Id)
            .Select(candidate => candidate.NutritionProfile.HeightCm).SingleAsync());
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task ConsumerProfiles_WhenUserIsMissing_ReturnAccessFailures() {
        var userId = UserId.New();
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var service = new UserProfileProjectionService(context.Users);

        Result<UserAiProfileModel> ai = await service.GetAiProfileAsync(userId, CancellationToken.None);
        Result<UserNotificationProfileModel> notifications = await service.GetAsync(userId, CancellationToken.None);
        Result<UserDashboardProfileModel> dashboard = await service.GetDashboardProfileAsync(userId, CancellationToken.None);
        Result<UserTdeeProfileModel> tdee = await service.GetTdeeProfileAsync(userId, CancellationToken.None);
        var day = new DateOnly(2026, 3, 8);
        Result<UserCalendarProfileModel> calendar = await service.GetCalendarProfileAsync(userId);
        Result<UserDiaryGoalsModel> goals = await service.GetDiaryGoalsAsync(userId, day, day);
        Result<UserEmailRecipientModel> recipient = await service.GetEmailRecipientAsync(userId, CancellationToken.None);
        Result<LanguageCode> language = await service.GetPreferredLanguageAsync(userId, CancellationToken.None);
        Result<UserClientGoalsModel> clientGoals = await service.GetClientGoalsAsync(userId, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal("Authentication.InvalidToken", Failure(ai).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(notifications).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(dashboard).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(calendar).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(goals).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(recipient).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(language).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(clientGoals).Code),
            () => Assert.Equal("Authentication.InvalidToken", Failure(tdee).Code));
    }

    [RequiresDockerFact]
    public async Task ConsumerProfiles_UsePersistedStateAndRejectInactiveOrDeletedAccounts() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var active = User.Create("profile-active@example.com", "hash");
        active.UpdateActivity(hydrationGoal: 2.5);
        active.UpdatePreferences(new UserPreferenceUpdate(language: "en", pushNotificationsEnabled: true));
        var inactive = User.Create("profile-inactive@example.com", "hash");
        inactive.Deactivate();
        var deleted = User.Create("profile-deleted@example.com", "hash");
        deleted.MarkDeleted(DateTime.UtcNow);
        context.Users.AddRange(active, inactive, deleted);
        await context.SaveChangesAsync();
        active.UpdateActivity(hydrationGoal: 9);
        active.UpdatePreferences(new UserPreferenceUpdate(language: "ru", pushNotificationsEnabled: false));
        active.Deactivate();
        var service = new UserProfileProjectionService(context.Users);

        Assert.Null(await service.EnsureCanAccessAsync(active.Id));
        Assert.Equal(2.5, Success(await service.GetHydrationProfileAsync(active.Id)).EffectiveWaterGoal);
        UserNotificationProfileModel notifications = Success(await service.GetAsync(active.Id));
        Assert.Equal("en", notifications.Language);
        Assert.Equal(active.HasPassword, notifications.HasPassword);
        Assert.True(notifications.PushNotificationsEnabled);
        var day = new DateOnly(2026, 3, 8);
        Assert.Equal(2.5, Success(await service.GetDiaryGoalsAsync(active.Id, day, day)).EffectiveWaterGoal);
        Assert.Equal("en", Success(await service.GetEmailRecipientAsync(active.Id, CancellationToken.None)).Language);
        Assert.Equal("en", Success(await service.GetPreferredLanguageAsync(active.Id, CancellationToken.None)).Value);
        Assert.Equal(2.5, Success(await service.GetClientGoalsAsync(active.Id, CancellationToken.None)).WaterGoal);
        foreach (User excluded in new[] { inactive, deleted }) {
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetCalendarProfileAsync(excluded.Id)).Code);
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetDiaryGoalsAsync(excluded.Id, day, day)).Code);
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetReportGoalsAsync(excluded.Id, day, day)).Code);
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetEmailRecipientAsync(excluded.Id, CancellationToken.None)).Code);
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetPreferredLanguageAsync(excluded.Id, CancellationToken.None)).Code);
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetClientGoalsAsync(excluded.Id, CancellationToken.None)).Code);
            Assert.Equal("Authentication.InvalidToken", (await service.EnsureCanAccessAsync(excluded.Id))?.Code);
            Assert.Equal("Authentication.InvalidToken", Failure(await service.GetAsync(excluded.Id)).Code);
            Assert.True((await service.GetDashboardProfileAsync(excluded.Id)).IsFailure);
            Assert.Null(await service.FindByIdAsync(excluded.Id, CancellationToken.None));
            Assert.NotNull(excluded.Email);
            Assert.Null(await service.FindByEmailAsync(excluded.Email, CancellationToken.None));
        }
        Assert.Equal(9, active.HydrationGoal);
        Assert.True(context.ChangeTracker.HasChanges());
        using var cancelled = new CancellationTokenSource();
        await cancelled.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetCalendarProfileAsync(active.Id, cancelled.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetDiaryGoalsAsync(active.Id, day, day, cancelled.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetEmailRecipientAsync(active.Id, cancelled.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetPreferredLanguageAsync(active.Id, cancelled.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetClientGoalsAsync(active.Id, cancelled.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetHydrationProfileAsync(active.Id, cancelled.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetAsync(active.Id, cancelled.Token));
    }

    [RequiresDockerFact]
    public async Task PreferredLanguageAndClientGoals_PreserveFallbacksForLegacyValues() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("legacy-profile@example.com", "hash");
        user.UpdateGoals(waterGoal: 2300);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new UserProfileProjectionService(context.Users);

        foreach ((string? stored, string expected) in new (string?, string)[] { (null, "en"), ("fr", "en"), ("RU-ru", "ru") }) {
            await context.Set<UserPreferences>().Where(preferences => preferences.Id == user.Id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(preferences => preferences.Language, stored));
            Assert.Equal(expected, Success(await service.GetPreferredLanguageAsync(user.Id, CancellationToken.None)).Value);
        }

        foreach (double? hydration in new double?[] { null, 2400 }) {
            await context.Set<UserNutritionProfile>().Where(profile => profile.Id == user.Id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(profile => profile.HydrationGoal, hydration));
            UserClientGoalsModel goals = Success(await service.GetClientGoalsAsync(user.Id, CancellationToken.None));
            Assert.Equal(hydration ?? 2300, goals.WaterGoal);
            Assert.Equal(hydration, goals.HydrationGoal);
        }

        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task CalendarProfile_PreservesMissingAndInvalidPersistedZoneIds() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("diary-time-zone@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new UserProfileProjectionService(context.Users);

        foreach (string? stored in new[] { null, "Unknown/Zone" }) {
            await context.Set<UserPreferences>().Where(preferences => preferences.Id == user.Id)
                .ExecuteUpdateAsync(setters => setters.SetProperty(preferences => preferences.TimeZoneId, stored));
            UserCalendarProfileModel calendar = Success(await service.GetCalendarProfileAsync(user.Id));
            Assert.Equal(stored, calendar.TimeZoneId);
        }
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task ProfileReaders_ShareScopedProjectionAndOnlyReadRequiredColumns() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("narrow-diary@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(language: "ru"));
        user.SetTimeZone("Asia/Kathmandu");
        using (DomainTime.Override(new ProfileClock(new DateTime(2026, 3, 7, 12, 0, 0, DateTimeKind.Utc)))) {
            user.UpdateGoals(new UserGoalUpdate(
                DailyCalorieTarget: 2100, ProteinTarget: 125, FatTarget: 65, CarbTarget: 220, FiberTarget: 30,
                WaterGoal: 2300, DesiredWeightKg: DesiredWeightKg.FromOptional(71), DesiredWaistCm: DesiredWaistCm.FromOptional(82),
                CalorieCyclingEnabled: true, SundayCalories: 2400));
            user.UpdateActivity(stepGoal: 9000);
        }
        seed.Users.Add(user);
        await seed.SaveChangesAsync();
        var capture = new QueryCapture();
        var services = new ServiceCollection();
        services.AddPersistenceRuntime(new ConfigurationBuilder().Build());
        services.AddSingleton(Substitute.For<IDomainEventPublisher>());
        services.AddScoped<SharedPersistenceDbContext>(_ => new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString()).AddInterceptors(capture).Options));
        services.AddUsersModule();
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IUserCalendarProfileReadService calendars = scope.ServiceProvider.GetRequiredService<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = scope.ServiceProvider.GetRequiredService<IUserDiaryGoalsReadService>();
        IUserEmailRecipientReader recipients = scope.ServiceProvider.GetRequiredService<IUserEmailRecipientReader>();
        IUserDashboardProfileReadService dashboards = scope.ServiceProvider.GetRequiredService<IUserDashboardProfileReadService>();
        IUserLanguageReadService languages = scope.ServiceProvider.GetRequiredService<IUserLanguageReadService>();
        IUserClientGoalsReadService clientGoals = scope.ServiceProvider.GetRequiredService<IUserClientGoalsReadService>();
        Assert.Same(calendars, languages);
        Assert.Same(calendars, clientGoals);
        Assert.Same(calendars, dashboards);
        Assert.Same(calendars, goals);
        Assert.Same(calendars, recipients);

        Assert.Equal("ru", Success(await languages.GetPreferredLanguageAsync(user.Id, CancellationToken.None)).Value);
        string languageSql = Assert.Single(capture.Commands);
        Assert.Contains("Language", languageSql, StringComparison.Ordinal);
        Assert.DoesNotContain("DailyCalorieTarget", languageSql, StringComparison.Ordinal);
        Assert.DoesNotContain("Email", languageSql, StringComparison.Ordinal);
        capture.Commands.Clear();

        UserClientGoalsModel targets = Success(await clientGoals.GetClientGoalsAsync(user.Id, CancellationToken.None));
        Assert.Equal(new UserClientGoalsModel(2100, 125, 65, 220, 30, 2300, HydrationGoal: null, 71, 82, 9000), targets);
        string clientSql = Assert.Single(capture.Commands);
        Assert.Contains("DailyCalorieTarget", clientSql, StringComparison.Ordinal);
        foreach (string unrelated in new[] { "Language", "Email", "SundayCalories", "UserGoalRevisions", "WeightGoals", "WaistGoals" }) {
            Assert.DoesNotContain(unrelated, clientSql, StringComparison.Ordinal);
        }
        capture.Commands.Clear();

        UserCalendarProfileModel calendar = Success(await calendars.GetCalendarProfileAsync(user.Id, CancellationToken.None));
        Assert.Equal(user.Id.Value, calendar.Id);
        Assert.Equal("Asia/Kathmandu", calendar.TimeZoneId);
        string calendarSql = Assert.Single(capture.Commands);
        Assert.Contains("TimeZoneId", calendarSql, StringComparison.Ordinal);
        Assert.DoesNotContain("DailyCalorieTarget", calendarSql, StringComparison.Ordinal);
        Assert.DoesNotContain("Email", calendarSql, StringComparison.Ordinal);
        capture.Commands.Clear();

        var sunday = new DateOnly(2026, 3, 8);
        UserDiaryGoalsModel diary = Success(await goals.GetDiaryGoalsAsync(user.Id, sunday, sunday.AddDays(1), CancellationToken.None));
        Assert.Equal(2300, diary.EffectiveWaterGoal);
        Assert.Equal(2400, diary.CalorieTargets[sunday]);
        Assert.Equal(2100, diary.CalorieTargets[sunday.AddDays(1)]);
        string goalSql = Assert.Single(capture.Commands);
        Assert.Contains("DailyCalorieTarget", goalSql, StringComparison.Ordinal);
        Assert.DoesNotContain("ProteinTarget", goalSql, StringComparison.Ordinal);
        Assert.DoesNotContain("Email", goalSql, StringComparison.Ordinal);
        capture.Commands.Clear();

        UserEmailRecipientModel recipient = Success(await recipients.GetEmailRecipientAsync(user.Id, CancellationToken.None));
        Assert.Equal(user.Email, recipient.Email);
        Assert.Equal("ru", recipient.Language);
        string emailSql = Assert.Single(capture.Commands);
        Assert.Contains("Email", emailSql, StringComparison.Ordinal);
        Assert.DoesNotContain("DailyCalorieTarget", emailSql, StringComparison.Ordinal);
        capture.Commands.Clear();

        UserDashboardProfileModel dashboard = Success(await dashboards.GetDashboardProfileAsync(
            user.Id, CancellationToken.None, sunday, sunday.AddDays(1)));
        Assert.Equal(2400, dashboard.GetCalorieTargetForDate(sunday));
        string dashboardSql = Assert.Single(capture.Commands);
        Assert.Contains("DashboardLayout", dashboardSql, StringComparison.Ordinal);
        Assert.DoesNotContain("Email", dashboardSql, StringComparison.Ordinal);
        Assert.DoesNotContain("Language", dashboardSql, StringComparison.Ordinal);
        capture.Commands.Clear();
        UserReportGoalsModel report = Success(await goals.GetReportGoalsAsync(user.Id, sunday, sunday.AddDays(1)));
        Assert.Equal(user.Id.Value, report.Id);
        foreach (DateOnly date in new[] { sunday.AddYears(-10), sunday, sunday.AddDays(1) }) {
            Assert.Equal(dashboard.GetGoalsForDate(date), report.GetGoalsForDate(date));
        }
        string reportSql = Assert.Single(capture.Commands);
        Assert.DoesNotContain("DesiredWeight", reportSql, StringComparison.Ordinal);
        Assert.DoesNotContain("TimeZoneId", reportSql, StringComparison.Ordinal);
        foreach (string sql in new[] { calendarSql, goalSql, emailSql, languageSql, clientSql, reportSql }) {
            Assert.DoesNotContain("DashboardLayout", sql, StringComparison.Ordinal);
            Assert.DoesNotContain("Password", sql, StringComparison.Ordinal);
        }
        Assert.Empty(scope.ServiceProvider.GetRequiredService<UsersDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task HydrationProjection_UsesOneNarrowQueryWithoutCredentialsRolesOrGoals() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("narrow-profile@example.com", "hash");
        user.UpdateActivity(hydrationGoal: 2.5);
        seed.Users.Add(user);
        await seed.SaveChangesAsync();
        var capture = new QueryCapture();
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString()).AddInterceptors(capture).Options;
        await using var context = new FoodDiaryDbContext(options);
        Result<UserHydrationProfileModel> result = await new UserProfileProjectionService(context.Users).GetHydrationProfileAsync(user.Id);

        Assert.Equal(2.5, Success(result).EffectiveWaterGoal);
        string sql = Assert.Single(capture.Commands);
        Assert.Contains("HydrationGoal", sql, StringComparison.Ordinal);
        foreach (string unrelated in new[] { "Password", "UserRoles", "WeightGoals", "WaistGoals" }) {
            Assert.DoesNotContain(unrelated, sql, StringComparison.Ordinal);
        }
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [ExcludeFromCodeCoverage]
    private sealed class QueryCapture : DbCommandInterceptor {
        public List<string> Commands { get; } = [];
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default) {
            Commands.Add(command.CommandText);
            return ValueTask.FromResult(result);
        }
    }

    private static T Success<T>(Result<T> result) {
        Assert.True(result.IsSuccess, result.Error.Message);
        return result.Value;
    }
    private static Error Failure(Result result) {
        Assert.True(result.IsFailure);
        return result.Error;
    }
}
