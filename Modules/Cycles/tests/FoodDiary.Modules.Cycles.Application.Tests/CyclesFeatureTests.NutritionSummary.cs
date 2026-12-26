using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Application.Queries.GetCycleNutritionSummary;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Meals.Contracts.Models;

namespace FoodDiary.Modules.Cycles.Application.Tests;

public partial class CyclesFeatureTests {

    [Theory]
    [InlineData(-2, 2)]
    [InlineData(0, 2)]
    [InlineData(2, 2)]
    [InlineData(3, 3)]
    public async Task GetCycleNutritionSummaryQueryHandler_WithExcludedEpisode_DoesNotRestoreNearbyBleedingStart(
        int bleedingOffset, int expectedCycles) {
        var user = User.Create("cycle-excluded-nutrition@example.com", "hash");
        DateOnly start = new(2026, 1, 1);
        var profile = CycleProfile.Create(user.Id, start);
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc));
        foreach (int offset in (int[])[0, 28 + bleedingOffset, 56, 84]) {
            profile.UpsertBleedingEntry(start.AddDays(offset), BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: null, notes: null);
        }
        MenstrualEpisode excluded = profile.ConfirmPeriodStart(start.AddDays(28));
        profile.UpdateMenstrualEpisode(excluded.Id, excluded.StartDate, excluded.EndDate, excludedFromPredictions: true);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateStatisticsReadService([
                CreateNutritionBucket(start, 2100, 18),
                CreateNutritionBucket(start.AddDays(1), 1800, 28),
                CreateNutritionBucket(start.AddDays(28 + bleedingOffset), 2100, 18),
                CreateNutritionBucket(start.AddDays(29 + bleedingOffset), 1800, 28),
                CreateNutritionBucket(start.AddDays(56), 2100, 18),
                CreateNutritionBucket(start.AddDays(57), 1800, 28),
            ]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, start, start.AddDays(84)), CancellationToken.None);

        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(ResultAssert.Success(result));
        Assert.Multiple(
            () => Assert.Equal(expectedCycles, summary.CompletedCyclesAnalyzed),
            () => Assert.Equal(0, summary.ComparableCycles),
            () => Assert.False(summary.HasEnoughNutritionData));
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithSymptomButNoKnownEnd_DoesNotInferNonBleedingDays() {
        var user = User.Create("cycle-nutrition@example.com", "hash");
        DateOnly startDate = new(2026, 4, 1);
        var profile = CycleProfile.Create(user.Id, startDate);
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, DateTime.UtcNow);
        profile.UpsertBleedingEntry(startDate, BleedingType.Bleeding, CycleFlowLevel.Heavy, painImpact: 8, notes: null);
        profile.UpsertSymptomEntry(startDate.AddDays(1), CycleSymptomCategory.Craving, 6, ["sweet"], note: null);
        profile.UpsertBleedingEntry(startDate.AddDays(28), BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: null, notes: null);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateStatisticsReadService([
                CreateNutritionBucket(startDate, calories: 2100, fiber: 18),
                CreateNutritionBucket(startDate.AddDays(1), calories: 1800, fiber: 28),
                CreateNutritionBucket(startDate.AddDays(2), calories: 1900, fiber: 20),
            ]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, startDate, startDate.AddDays(29)),
            CancellationToken.None);

        ResultAssert.Success(result);
        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(result.Value);
        Assert.Equal(2, summary.LoggedCycleDays);
        Assert.Equal(3, summary.DaysWithMeals);
        Assert.Equal(1, summary.BleedingDays);
        Assert.Equal(0, summary.ComparableCycles);
        Assert.Equal(0, summary.AverageCaloriesOnNonBleedingCycleDays);
        Assert.Equal(8, summary.AveragePainImpactOnDaysWithMeals);
        Assert.False(summary.HasEnoughNutritionData);
    }

    [Theory]
    [InlineData(1, 1, 0)]
    [InlineData(2, 0, 0)]
    [InlineData(2, 1, 0)]
    [InlineData(1, 2, 0)]
    [InlineData(2, 2, 3)]
    public async Task NutritionComparison_RequiresTwoMealDaysInEachGroupPerCycle(int during, int after, int comparable) {
        var user = User.Create("cycle-nutrition-enough@example.com", "hash");
        DateOnly start = new(2026, 4, 1);
        var profile = CycleProfile.Create(user.Id, start);
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, DateTime.UtcNow);
        foreach (int offset in (int[])[0, 28, 56, 84]) {
            DateOnly date = start.AddDays(offset);
            profile.UpsertBleedingEntry(date, BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: null, notes: null);
            MenstrualEpisode episode = profile.ConfirmPeriodStart(date);
            profile.UpdateMenstrualEpisode(episode.Id, date, date.AddDays(4));
        }
        var buckets = new List<MealNutritionStatisticsBucket>();
        foreach (int offset in (int[])[0, 28, 56]) {
            for (int i = 0; i < during; i++) {
                buckets.Add(CreateNutritionBucket(start.AddDays(offset + i), 2100, 18));
            }
            for (int i = 0; i < after; i++) {
                buckets.Add(CreateNutritionBucket(start.AddDays(offset + i + 5), 1800, 28));
            }
        }
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile), CreateStatisticsReadService(buckets), CreateCurrentUserAccessService(user));

        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(ResultAssert.Success(await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, start, start.AddDays(84)), CancellationToken.None)));

        Assert.Multiple(
            () => Assert.Equal(3, summary.CompletedCyclesAnalyzed),
            () => Assert.Equal(comparable, summary.ComparableCycles),
            () => Assert.Equal(comparable == 3, summary.HasEnoughNutritionData),
            () => Assert.Equal(15, summary.BleedingDays),
            () => Assert.Equal(15, summary.LoggedCycleDays),
            () => Assert.Equal(3 * (during + after), summary.DaysWithMeals),
            () => Assert.Equal(comparable > 0 ? 2100 : 0, summary.AverageCaloriesOnBleedingDays),
            () => Assert.Equal(comparable > 0 ? 1800 : 0, summary.AverageCaloriesOnNonBleedingCycleDays));
    }

    [Fact]
    public async Task NutritionComparison_ExcludedBoundaryEndsPriorCycleAndUnknownDaysStayUnclassified() {
        var user = User.Create("cycle-boundaries@example.test", "hash");
        DateOnly start = new(2026, 1, 1);
        var profile = CycleProfile.Create(user.Id, start);
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, DateTime.UtcNow);
        foreach (int offset in (int[])[0, 1, 28, 56]) {
            profile.UpsertBleedingEntry(start.AddDays(offset), BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: null, notes: null);
        }
        foreach (int offset in (int[])[7, 8]) {
            profile.UpsertBleedingEntry(start.AddDays(offset), BleedingType.Bleeding, CycleFlowLevel.None, painImpact: null, notes: null);
        }
        profile.UpsertBleedingEntry(start.AddDays(9), BleedingType.Spotting, CycleFlowLevel.Light, painImpact: null, notes: null);
        MenstrualEpisode excluded = profile.ConfirmPeriodStart(start.AddDays(28));
        profile.UpdateMenstrualEpisode(excluded.Id, excluded.StartDate, start.AddDays(33), excludedFromPredictions: true);
        profile.UpsertBleedingEntry(start.AddDays(33), BleedingType.Bleeding, CycleFlowLevel.Light, painImpact: null, notes: null);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateStatisticsReadService([
                CreateNutritionBucket(start, 2100, 18),
                CreateNutritionBucket(start.AddDays(1), 1900, 20),
                CreateNutritionBucket(start.AddDays(7), 1600, 22),
                CreateNutritionBucket(start.AddDays(8), 1800, 26),
                CreateNutritionBucket(start.AddDays(9), 4000, 30),
                CreateNutritionBucket(start.AddDays(10), 4000, 30),
                CreateNutritionBucket(start.AddDays(28), 4000, 30),
                CreateNutritionBucket(start.AddDays(33), 4000, 30),
            ]), CreateCurrentUserAccessService(user));

        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(ResultAssert.Success(await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, start, start.AddDays(56)), CancellationToken.None)));

        Assert.Multiple(
            () => Assert.Equal(1, summary.CompletedCyclesAnalyzed),
            () => Assert.Equal(1, summary.ComparableCycles),
            () => Assert.False(summary.HasEnoughNutritionData),
            () => Assert.Equal(5, summary.LoggedCycleDays),
            () => Assert.Equal(6, summary.DaysWithMeals),
            () => Assert.Equal(2, summary.BleedingDays),
            () => Assert.Equal(2000, summary.AverageCaloriesOnBleedingDays),
            () => Assert.Equal(1700, summary.AverageCaloriesOnNonBleedingCycleDays),
            () => Assert.Equal(19, summary.AverageFiberOnBleedingDays),
            () => Assert.Equal(24, summary.AverageFiberOnNonBleedingCycleDays));
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithMissingCycle_ReturnsNull() {
        var user = User.Create("cycle-nutrition-missing@example.com", "hash");
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new NoopCycleRepository(),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-7), DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithoutNutritionConsent_ReturnsConsentRequiredSummary() {
        var user = User.Create("cycle-nutrition-consent-required@example.com", "hash");
        DateOnly from = new(2026, 4, 1);
        var profile = CycleProfile.Create(user.Id, from);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, from, from.AddDays(7)),
            CancellationToken.None);

        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(ResultAssert.Success(result));
        Assert.Multiple(
            () => Assert.True(summary.ConsentRequired),
            () => Assert.Equal("Unavailable", summary.DataSufficiency),
            () => Assert.Contains("nutrition_consent_required", summary.ReasonCodes!, StringComparer.Ordinal));
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithoutCompletedIntervals_ReturnsInsufficientSummary() {
        var user = User.Create("cycle-nutrition-no-intervals@example.com", "hash");
        DateOnly from = new(2026, 4, 1);
        var profile = CycleProfile.Create(user.Id, from);
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, DateTime.UtcNow);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, from, from.AddDays(7)),
            CancellationToken.None);

        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(ResultAssert.Success(result));
        Assert.Multiple(
            () => Assert.False(summary.ConsentRequired),
            () => Assert.Equal("Insufficient", summary.DataSufficiency),
            () => Assert.Equal(0, summary.CompletedCyclesAnalyzed));
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WhenStatisticsFails_ReturnsFailure() {
        var user = User.Create("cycle-statistics-failure@example.com", "hash");
        var profile = CycleProfile.Create(user.Id, new DateOnly(2026, 4, 1));
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, DateTime.UtcNow);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateFailingStatisticsReadService(Errors.Validation.Invalid("statistics", "Statistics unavailable.")),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-7), DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithEmptyUserId_ReturnsInvalidToken() {
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new NoopCycleRepository(),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(User.Create("cycle-nutrition-empty-user@example.com", "hash")));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(Guid.Empty, DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-7), DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithInvertedDates_ReturnsValidationFailure() {
        var user = User.Create("cycle-nutrition-inverted@example.com", "hash");
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new NoopCycleRepository(),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, DateOnly.FromDateTime(DateTime.UtcNow), DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("DateFrom", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithTooLargeRange_ReturnsValidationFailure() {
        var user = User.Create("cycle-nutrition-long-range@example.com", "hash");
        DateOnly from = new(2025, 1, 1);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new NoopCycleRepository(),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, from, from.AddDays(367)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("one year", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("cycle-nutrition-deleted@example.com", "hash");
        user.MarkDeleted(DateTime.UtcNow);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new NoopCycleRepository(),
            CreateStatisticsReadService([]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-7), DateOnly.FromDateTime(DateTime.UtcNow)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetCycleNutritionSummaryQueryHandler_WithFertilitySignalOnly_IncludesLoggedDay() {
        var user = User.Create("cycle-nutrition-fertility@example.com", "hash");
        DateOnly startDate = new(2026, 4, 1);
        var profile = CycleProfile.Create(user.Id, startDate);
        profile.GrantConsent(CycleConsentPurpose.NutritionInsights, DateTime.UtcNow);
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        profile.UpsertBleedingEntry(startDate, BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: null, notes: null);
        profile.UpsertFertilitySignal(startDate.AddDays(1), 36.62, OvulationTestResult.Positive, "egg white", hadSex: true, notes: null);
        profile.UpsertBleedingEntry(startDate.AddDays(28), BleedingType.Bleeding, CycleFlowLevel.Medium, painImpact: null, notes: null);
        GetCycleNutritionSummaryQueryHandler handler = CreateCycleNutritionSummaryHandler(
            new InMemoryCycleRepository(profile),
            CreateStatisticsReadService([CreateNutritionBucket(startDate.AddDays(1), calories: 1900, fiber: 22)]),
            CreateCurrentUserAccessService(user));

        Result<CycleNutritionSummaryModel?> result = await handler.Handle(
            new GetCycleNutritionSummaryQuery(user.Id.Value, startDate, startDate.AddDays(29)),
            CancellationToken.None);

        ResultAssert.Success(result);
        CycleNutritionSummaryModel summary = Assert.IsType<CycleNutritionSummaryModel>(result.Value);
        Assert.Equal(2, summary.LoggedCycleDays);
        Assert.Equal(1, summary.DaysWithMeals);
        Assert.Equal(1, summary.BleedingDays);
        Assert.Equal(0, summary.AverageCaloriesOnNonBleedingCycleDays);
        Assert.Contains("at_least_three_comparable_cycles_required", summary.ReasonCodes!, StringComparer.Ordinal);
    }
}
