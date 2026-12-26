using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Cycles.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace FoodDiary.Modules.Cycles.Infrastructure.IntegrationTests;

#pragma warning disable MA0004

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class CycleRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Repository_CoversDetailsTrackingCurrentAndUserQueries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"cycle-repo-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var repository = new CycleRepository(context.CycleProfiles);
        var profile = CycleProfile.Create(
            user.Id,
            today.AddDays(-28),
            CycleTrackingMode.TryingToConceive,
            averageCycleLength: 30,
            averagePeriodLength: 6,
            lutealLength: 13,
            isRegular: true,
            isOnboardingComplete: true,
            showFertilityEstimates: true,
            discreetNotifications: false,
            notes: "Initial");
        AddCycleDetails(profile, today);
        await repository.AddAsync(profile);
        await context.SaveChangesAsync();

        CycleProfile? tracked = await repository.GetByIdAsync(profile.Id, user.Id, includeDetails: true, asTracking: true);
        Assert.NotNull(tracked);
        tracked.UpdateSettings(new CycleProfileSettings(
            tracked.Mode,
            tracked.AverageCycleLength,
            tracked.AveragePeriodLength,
            tracked.LutealLength,
            tracked.IsRegular,
            tracked.IsOnboardingComplete,
            tracked.ShowFertilityEstimates,
            tracked.DiscreetNotifications,
            Notes: "Updated"));
        tracked.UpsertSymptomEntry(today, CycleSymptomCategory.Pain, 5, ["mild"], "updated");
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        context.ChangeTracker.Clear();
        CycleProfile? byId = await repository.GetByIdAsync(profile.Id, user.Id, includeDetails: true);
        CycleProfile? current = await repository.GetCurrentAsync(user.Id, includeDetails: true);

        Assert.Equal("Updated", byId?.Notes);
        Assert.NotEmpty(byId!.BleedingEntries);
        Assert.NotEmpty(byId.SymptomEntries);
        Assert.NotEmpty(byId.Factors);
        Assert.NotEmpty(byId.FertilitySignals);
        Assert.Equal("Daily note", Assert.Single(byId.DayNotes).Notes);
        Assert.NotNull(current);
        Assert.Equal(profile.Id, current.Id);
        Assert.Equal(EntityState.Unchanged, context.Entry(current).State);
        current.ConfirmPeriodStart(today);
        await repository.UpdateAsync(current);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        CycleProfile? updated = await repository.GetByIdAsync(profile.Id, user.Id, includeDetails: true);
        Assert.NotNull(updated);
        Assert.Contains(updated.MenstrualEpisodes,
            episode => episode.StartDate == today && episode.Status == MenstrualEpisodeStatus.Confirmed);
    }

    [RequiresDockerFact]
    public async Task TrackedDetails_RehydrateEveryOwnedNavigationAndThePredictionForeignKey() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("cycle-owned-navigation@example.test", "hash");
        var today = new DateOnly(2026, 10, 21);
        var profile = CycleProfile.Create(user.Id, today.AddDays(-28));
        AddCycleDetails(profile, today);
        profile.ConfirmPeriodStart(today.AddDays(-3));
        profile.RecordPredictionRevision(new DateTime(2026, 10, 21, 12, 0, 0, DateTimeKind.Utc), today.AddDays(25), today.AddDays(27),
            "high", "sufficient", "stable", completedCycleCount: 4, calibrationSampleCount: 3,
            historicalCoveragePercent: 95.5, meanAbsoluteErrorDays: 1.2, reasonCodes: ["regular"], algorithmVersion: "v2");
        context.AddRange(user, profile);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new CycleRepository(context.CycleProfiles);

        CycleProfile? loaded = await repository.GetByIdAsync(profile.Id, user.Id, includeDetails: true, asTracking: true);

        Assert.NotNull(loaded);
        Assert.All(loaded.BleedingEntries, entry => Assert.Same(loaded, entry.CycleProfile));
        Assert.All(loaded.SymptomEntries, entry => Assert.Same(loaded, entry.CycleProfile));
        Assert.Same(loaded, Assert.Single(loaded.Factors).CycleProfile);
        Assert.Same(loaded, Assert.Single(loaded.FertilitySignals).CycleProfile);
        Assert.Same(loaded, Assert.Single(loaded.MenstrualEpisodes).CycleProfile);
        Assert.Equal(2, loaded.Consents.Count);
        Assert.All(loaded.Consents, consent => Assert.Same(loaded, consent.CycleProfile));
        Assert.Same(loaded, Assert.Single(loaded.DayNotes).CycleProfile);
        CyclePredictionRevision revision = Assert.Single(loaded.PredictionRevisions);
        Assert.Equal(profile.Id, revision.CycleProfileId);
        Assert.Same(loaded, revision.CycleProfile);
        Assert.Equal(2, loaded.BleedingEntries.Count);
        Assert.Single(loaded.SymptomEntries);
        Assert.All(context.ChangeTracker.Entries(), entry => Assert.Equal(EntityState.Unchanged, entry.State));
    }

    [RequiresDockerFact]
    public async Task Delete_RemovesOnlyCycleAggregate() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"cycle-delete-{Guid.NewGuid():N}@example.com", "hash");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var profile = CycleProfile.Create(user.Id, today.AddDays(-28));
        AddCycleDetails(profile, today);
        profile.ConfirmPeriodStart(today.AddDays(-3));
        var meal = Meal.Create(user.Id, today.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), MealType.Dinner);
        context.Users.Add(user);
        context.Meals.Add(meal);
        var repository = new CycleRepository(context.CycleProfiles);
        await repository.AddAsync(profile);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        CycleProfile? tracked = await repository.GetByIdAsync(profile.Id, user.Id, includeDetails: false, asTracking: true);
        Assert.NotNull(tracked);
        await repository.DeleteAsync(tracked);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        Assert.Multiple(
            () => Assert.False(context.CycleProfiles.Any(item => item.Id == profile.Id)),
            () => Assert.False(context.Set<CycleDayNote>().Any(item => item.CycleProfileId == profile.Id)),
            () => Assert.False(context.CycleBleedingEntries.Any(item => item.CycleProfileId == profile.Id)),
            () => Assert.False(context.CycleSymptomEntries.Any(item => item.CycleProfileId == profile.Id)),
            () => Assert.False(context.CycleFactors.Any(item => item.CycleProfileId == profile.Id)),
            () => Assert.False(context.FertilitySignals.Any(item => item.CycleProfileId == profile.Id)),
            () => Assert.False(context.CycleMenstrualEpisodes.Any(item => item.CycleProfileId == profile.Id)),
            () => Assert.True(context.Users.Any(item => item.Id == user.Id)),
            () => Assert.True(context.Meals.Any(item => item.Id == meal.Id)));
    }

    [RequiresDockerFact]
    public async Task CurrentReadModel_DoesNotUseSingleQueryForMultipleCollections() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(connectionString)
            .ConfigureWarnings(warnings => warnings.Throw(RelationalEventId.MultipleCollectionIncludeWarning))
            .Options;
        await using var context = new FoodDiaryDbContext(options);
        await context.Database.MigrateAsync();

        var user = User.Create($"cycle-read-model-{Guid.NewGuid():N}@example.com", "hash");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var profile = CycleProfile.Create(
            user.Id,
            today.AddDays(-28),
            CycleTrackingMode.TryingToConceive,
            averageCycleLength: 30,
            averagePeriodLength: 6,
            lutealLength: 13,
            isRegular: true,
            isOnboardingComplete: true,
            showFertilityEstimates: true,
            discreetNotifications: false,
            notes: "Initial");
        AddCycleDetails(profile, today);
        context.Users.Add(user);
        context.CycleProfiles.Add(profile);
        await context.SaveChangesAsync();

        var repository = new CycleRepository(context.CycleProfiles);
        CycleProfileReadModel? readModel = await repository.GetCurrentReadModelAsync(user.Id);

        Assert.NotNull(readModel);
        Assert.Multiple(
            () => Assert.Equal(2, readModel.BleedingEntries.Count),
            () => Assert.Single(readModel.SymptomEntries),
            () => Assert.Single(readModel.Factors),
            () => Assert.Single(readModel.FertilitySignals),
            () => Assert.Equal("Daily note", Assert.Single(readModel.DayNotes!).Notes));
    }

    [RequiresDockerFact]
    public async Task Privacy_ReturnsOnlyCurrentOwnerConsentFlagsWithoutTrackingJournalEntries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"cycle-privacy-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"cycle-other-{Guid.NewGuid():N}@example.com", "hash");
        var today = new DateOnly(2026, 10, 21);
        var profile = CycleProfile.Create(user.Id, today.AddDays(-28));
        AddCycleDetails(profile, today);
        context.AddRange(user, other, profile);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new CycleRepository(context.CycleProfiles);

        CyclePrivacyReadModel? privacy = await repository.GetPrivacyAsync(user.Id);
        CyclePrivacyReadModel? missing = await repository.GetPrivacyAsync(other.Id);

        Assert.Multiple(
            () => Assert.Equal(new CyclePrivacyReadModel(profile.Id.Value, NutritionInsightsConsentGranted: false, FertilitySignalsConsentGranted: true), privacy),
            () => Assert.Null(missing),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    private static void AddCycleDetails(CycleProfile profile, DateOnly today) {
        profile.SetDayNotes(today.AddDays(-1), "Daily note");
        profile.UpsertBleedingEntry(today.AddDays(-3), BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: 4, notes: "start");
        profile.UpsertBleedingEntry(today.AddDays(-2), BleedingType.Spotting, CycleFlowLevel.Light, painImpact: 1, notes: "spotting");
        profile.UpsertSymptomEntry(today, CycleSymptomCategory.Pain, 3, ["lower"], "minor");
        profile.UpsertFactor(CycleFactorType.NonHormonalContraception, today.AddDays(-5), today.AddDays(-1), "tracking");
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        profile.UpsertFertilitySignal(today, 36.7, OvulationTestResult.Negative, "sticky", hadSex: false, notes: "signal");
    }
}
