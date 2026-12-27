using System.Globalization;
using System.Text;
using FoodDiary.Modules.Meals.Application.Queries.ReadMealsForExport;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealsForExport;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Testing;
using FoodDiary.Modules.Cycles.Application.Queries.GetCurrentCycle;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Application.Queries.ExportCycle;
using FoodDiary.Modules.Export.Application.Queries.ExportDiary;
using FoodDiary.Modules.Export.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Tests;

[ExcludeFromCodeCoverage]
public class ExportFeatureTests {
    private static readonly DateTime TestDate = new(2026, 4, 1, 0, 0, 0, DateTimeKind.Utc);
    private static readonly DateOnly CycleTestDate = new(2026, 4, 1);

    [Theory]
    [InlineData(-840, -840)]
    [InlineData(840, 840)]
    [InlineData(-841, -360)]
    [InlineData(841, -360)]
    public void ExportDiaryDateRangePolicy_ResolvesExplicitAndFallbackOffsets(
        int requestedOffsetMinutes,
        int expectedOffsetMinutes) {
        DateTime from = new(2026, 4, 1, 6, 0, 0, DateTimeKind.Utc);

        bool resolved = ExportDiaryDateRangePolicy.TryResolve(
            from,
            from.AddHours(1),
            requestedOffsetMinutes,
            out DateTime normalizedFrom,
            out DateTime normalizedTo,
            out TimeSpan displayOffset);

        Assert.Multiple(
            () => Assert.True(resolved),
            () => Assert.Equal(from, normalizedFrom),
            () => Assert.Equal(from.AddHours(1), normalizedTo),
            () => Assert.Equal(TimeSpan.FromMinutes(expectedOffsetMinutes), displayOffset));
    }

    [Fact]
    public void ExportDiaryDateRangePolicy_WhenFallbackUsesNextDay_ResolvesPositiveOffset() {
        DateTime from = new(2026, 4, 1, 18, 0, 0, DateTimeKind.Utc);

        bool resolved = ExportDiaryDateRangePolicy.TryResolve(
            from,
            from,
            timeZoneOffsetMinutes: null,
            out _,
            out _,
            out TimeSpan displayOffset);

        Assert.True(resolved);
        Assert.Equal(TimeSpan.FromHours(6), displayOffset);
    }

    [Fact]
    public void ExportDiaryDateRangePolicy_WhenOffsetWouldOverflow_ReturnsFalse() {
        bool resolved = ExportDiaryDateRangePolicy.TryResolve(
            DateTime.MaxValue,
            DateTime.MaxValue,
            timeZoneOffsetMinutes: 1,
            out _,
            out _,
            out _);

        Assert.False(resolved);
    }

    private static Meal CreateMeal(
        UserId? userId = null,
        DateTime? date = null,
        MealType? mealType = MealType.Breakfast,
        string? comment = null) {
        var meal = Meal.Create(userId ?? UserId.New(), date ?? TestDate, mealType, comment);
        meal.ApplyNutrition(new MealNutritionUpdate(500, 30, 20, 60, 5, 0, IsAutoCalculated: true));
        return meal;
    }

    private static MealProjectionReadModel ToReadModel(Meal meal) =>
        new(
            meal.Id.Value,
            meal.Date,
            meal.MealType,
            meal.Comment,
            meal.ImageUrl,
            meal.ImageAssetId?.Value,
            meal.TotalCalories,
            meal.TotalProteins,
            meal.TotalFats,
            meal.TotalCarbs,
            meal.TotalFiber,
            meal.TotalAlcohol,
            meal.IsNutritionAutoCalculated,
            meal.ManualCalories,
            meal.ManualProteins,
            meal.ManualFats,
            meal.ManualCarbs,
            meal.ManualFiber,
            meal.ManualAlcohol,
            meal.PreMealSatietyLevel,
            meal.PostMealSatietyLevel,
            [],
            []);

    private static ExportDiaryQueryHandler CreateHandler(IReadOnlyList<Meal> meals) =>
        CreateHandler(CreateMealExportReadService(meals));

    private static ExportDiaryQueryHandler CreateHandler(ISender diaryReadService) =>
        new(diaryReadService, CreateCurrentUserAccessService(), CreatePdfGenerator(out _));

    [Fact]
    public async Task ExportDiary_WithMeals_ReturnsCsvFileResult() {
        var userId = UserId.New();
        Meal[] meals = [CreateMeal(userId), CreateMeal(userId, TestDate.AddDays(1), MealType.Lunch)];
        ExportDiaryQueryHandler handler = CreateHandler(meals);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("text/csv", result.Value.ContentType);
        Assert.Contains("food-diary-", result.Value.FileName, StringComparison.Ordinal);
        Assert.EndsWith(".csv", result.Value.FileName, StringComparison.Ordinal);
        Assert.True(result.Value.Content.Length > 0);
    }

    [Fact]
    public async Task ExportDiary_WithPdfFormat_ReturnsPdfFileResult() {
        var userId = UserId.New();
        Meal[] meals = [CreateMeal(userId)];
        IDiaryPdfGenerator pdfGenerator = CreatePdfGenerator(out Func<(string? Locale, int? TimeZoneOffsetMinutes, string? ReportOrigin)> getPdfCall);
        var handler = new ExportDiaryQueryHandler(CreateMealExportReadService(meals), CreateCurrentUserAccessService(), pdfGenerator);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(1), ExportFormat.Pdf, "ru", 240, "https://Ð´Ð½ÐµÐ²Ð½Ð¸ÐºÐµÐ´Ñ‹.Ñ€Ñ„"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("application/pdf", result.Value.ContentType);
        Assert.EndsWith(".pdf", result.Value.FileName, StringComparison.Ordinal);
        (string? locale, int? timeZoneOffsetMinutes, string? reportOrigin) = getPdfCall();
        Assert.Equal("ru", locale);
        Assert.Equal(240, timeZoneOffsetMinutes);
        Assert.Equal("https://Ð´Ð½ÐµÐ²Ð½Ð¸ÐºÐµÐ´Ñ‹.Ñ€Ñ„", reportOrigin);
    }

    [Fact]
    public async Task ExportDiary_WithUnsafeReportOrigin_DropsOriginBeforePdfGeneration() {
        var userId = UserId.New();
        IDiaryPdfGenerator pdfGenerator = CreatePdfGenerator(out Func<(string? Locale, int? TimeZoneOffsetMinutes, string? ReportOrigin)> getPdfCall);
        var handler = new ExportDiaryQueryHandler(CreateMealExportReadService([]), CreateCurrentUserAccessService(), pdfGenerator);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(1), ExportFormat.Pdf, ReportOrigin: "javascript:alert(1)"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(getPdfCall().ReportOrigin);
    }

    [Fact]
    public async Task ExportDiary_WithLocalDayUtcBoundaries_PreservesRequestedInstants() {
        var userId = UserId.New();
        IMealRepository repository = CreateMealRepository([], out Func<(DateTime? DateFrom, DateTime? DateTo)> getLastPeriod);
        ExportDiaryQueryHandler handler = CreateHandler(RequestTestSender.Create(new ReadMealsForExportQueryHandler(repository)));
        DateTime localDayStartUtc = new DateTimeOffset(2026, 5, 4, 0, 0, 0, TimeSpan.FromHours(4)).UtcDateTime;
        DateTime localDayEndUtc = new DateTimeOffset(2026, 5, 4, 23, 59, 59, 999, TimeSpan.FromHours(4)).UtcDateTime;

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, localDayStartUtc, localDayEndUtc, ExportFormat.Pdf),
            CancellationToken.None);

        ResultAssert.Success(result);
        (DateTime? dateFrom, DateTime? dateTo) = getLastPeriod();
        Assert.Equal(localDayStartUtc, dateFrom);
        Assert.Equal(localDayEndUtc, dateTo);
    }

    [Fact]
    public async Task ExportDiary_WithRepositoryOverfetch_FiltersToRequestedInstants() {
        var userId = UserId.New();
        DateTime localDayStartUtc = new DateTimeOffset(2026, 5, 4, 0, 0, 0, TimeSpan.FromHours(4)).UtcDateTime;
        DateTime localDayEndUtc = new DateTimeOffset(2026, 5, 4, 23, 59, 59, 999, TimeSpan.FromHours(4)).UtcDateTime;
        Meal beforeMeal = CreateMeal(userId, localDayStartUtc.AddMinutes(-1), comment: "outside before");
        Meal includedMeal = CreateMeal(userId, localDayStartUtc.AddMinutes(1), comment: "inside period");
        Meal afterMeal = CreateMeal(userId, localDayEndUtc.AddMilliseconds(1), comment: "outside after");
        ExportDiaryQueryHandler handler = CreateHandler([beforeMeal, includedMeal, afterMeal]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, localDayStartUtc, localDayEndUtc),
            CancellationToken.None);

        ResultAssert.Success(result);
        string content = Encoding.UTF8.GetString(result.Value.Content);
        Assert.Contains("inside period", content, StringComparison.Ordinal);
        Assert.DoesNotContain("outside before", content, StringComparison.Ordinal);
        Assert.DoesNotContain("outside after", content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportDiary_WithCsvFormat_UsesLocalDatesForFilenameAndRows() {
        var userId = UserId.New();
        DateTime localDayStartUtc = new DateTimeOffset(2026, 5, 4, 0, 0, 0, TimeSpan.FromHours(4)).UtcDateTime;
        DateTime localDayEndUtc = new DateTimeOffset(2026, 5, 4, 23, 59, 59, 999, TimeSpan.FromHours(4)).UtcDateTime;
        Meal meal = CreateMeal(userId, localDayStartUtc.AddHours(1), comment: "local day meal");
        ExportDiaryQueryHandler handler = CreateHandler([meal]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, localDayStartUtc, localDayEndUtc, ExportFormat.Csv, TimeZoneOffsetMinutes: 240),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Contains("food-diary-2026-05-04-to-2026-05-04.csv", result.Value.FileName, StringComparison.Ordinal);
        string content = Encoding.UTF8.GetString(result.Value.Content);
        Assert.Contains("2026-05-04,Breakfast", content, StringComparison.Ordinal);
        Assert.Contains("local day meal", content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportDiary_WithMissingTimeZoneOffset_InfersDisplayDateFromRangeStart() {
        var userId = UserId.New();
        DateTime localDayStartUtc = new DateTimeOffset(2026, 5, 4, 0, 0, 0, TimeSpan.FromHours(4)).UtcDateTime;
        DateTime localDayEndUtc = new DateTimeOffset(2026, 5, 4, 23, 59, 59, 999, TimeSpan.FromHours(4)).UtcDateTime;
        Meal meal = CreateMeal(userId, localDayStartUtc.AddHours(1));
        ExportDiaryQueryHandler handler = CreateHandler([meal]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, localDayStartUtc, localDayEndUtc),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Contains("food-diary-2026-05-04-to-2026-05-04.csv", result.Value.FileName, StringComparison.Ordinal);
        string content = Encoding.UTF8.GetString(result.Value.Content);
        Assert.Contains("2026-05-04,Breakfast", content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportDiary_WithNoMeals_ReturnsHeaderOnly() {
        var userId = UserId.New();
        ExportDiaryQueryHandler handler = CreateHandler([]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Success(result);
        string content = Encoding.UTF8.GetString(result.Value.Content);
        Assert.Contains("Date,MealType,Calories", content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportDiary_WithNullUserId_ReturnsFailure() {
        ExportDiaryQueryHandler handler = CreateHandler([]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(UserId: null, TestDate, TestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task ExportDiary_WithDateFromAfterDateTo_ReturnsValidationFailure() {
        var userId = UserId.New();
        ExportDiaryQueryHandler handler = CreateHandler([]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate.AddDays(1), TestDate),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task ExportDiary_WithRangeOverOneYear_ReturnsValidationFailure() {
        var userId = UserId.New();
        ExportDiaryQueryHandler handler = CreateHandler([]);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(367)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task ExportDiary_WithMoreThanPdfMealLimit_RejectsBeforeRendering() {
        var userId = UserId.New();
        ISender diaryReadService = Substitute.For<ISender>();
        diaryReadService
            .Send(Arg.Is<ReadMealsForExportQuery>(q => q.UserId == userId && q.Limit == ExportDiaryQueryHandler.MaxPdfMealCount + 1), Arg.Any<CancellationToken>())
            .Returns(Enumerable.Range(0, ExportDiaryQueryHandler.MaxPdfMealCount + 1).Select(_ => ToReadModel(CreateMeal(userId, TestDate))).ToArray());
        IDiaryPdfGenerator pdfGenerator = Substitute.For<IDiaryPdfGenerator>();
        var handler = new ExportDiaryQueryHandler(diaryReadService, CreateCurrentUserAccessService(), pdfGenerator);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(1), ExportFormat.Pdf),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        await pdfGenerator.DidNotReceiveWithAnyArgs().GenerateAsync(
            default!, default, default, default, default, default, default);
    }

    [Fact]
    public async Task ExportDiary_ReadsOnlyLimitPlusSentinelAndRejectsOverflow() {
        var userId = UserId.New();
        ISender mealExportReadService = Substitute.For<ISender>();
        const int limit = ExportDiaryQueryHandler.MaxCsvMealCount;
        MealProjectionReadModel[] meals = [.. Enumerable.Range(0, limit + 1)
            .Select(_ => ToReadModel(CreateMeal(userId, TestDate)))];
        mealExportReadService
            .Send(Arg.Is<ReadMealsForExportQuery>(q => q.UserId == userId && q.DateFrom == TestDate && q.DateTo == TestDate.AddDays(1) && q.Limit == limit + 1), Arg.Any<CancellationToken>())
            .Returns(meals);
        ExportDiaryQueryHandler handler = CreateHandler(mealExportReadService);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, TestDate, TestDate.AddDays(1)), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        await mealExportReadService.Received(1).Send(Arg.Is<ReadMealsForExportQuery>(q => q.UserId == userId && q.DateFrom == TestDate && q.DateTo == TestDate.AddDays(1) && q.Limit == limit + 1), CancellationToken.None);
    }

    [Theory]
    [InlineData(true, 840)]
    [InlineData(true, null)]
    [InlineData(false, -840)]
    public async Task ExportDiary_WithDateThatOverflowsDisplayOffset_ReturnsValidationFailure(
        bool useMaximumDate,
        int? timeZoneOffsetMinutes) {
        var userId = UserId.New();
        ExportDiaryQueryHandler handler = CreateHandler([]);
        var date = DateTime.SpecifyKind(
            useMaximumDate ? DateTime.MaxValue : DateTime.MinValue,
            DateTimeKind.Utc);

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(userId.Value, date, date, TimeZoneOffsetMinutes: timeZoneOffsetMinutes),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task ExportDiary_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("export-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new ExportDiaryQueryHandler(
            CreateMealExportReadService([]),
            CreateCurrentUserAccessService(user),
            CreatePdfGenerator(out _));

        Result<FileExportResult> result = await handler.Handle(
            new ExportDiaryQuery(user.Id.Value, TestDate, TestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task ExportCycle_WithCurrentProfile_ReturnsCycleCsv() {
        var userId = UserId.New();
        var profile = CycleProfile.Create(userId, CycleTestDate);
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        profile.UpsertBleedingEntry(CycleTestDate, BleedingType.Bleeding, CycleFlowLevel.Heavy, painImpact: 8, notes: "heavy, painful");
        profile.UpsertSymptomEntry(CycleTestDate, CycleSymptomCategory.Mood, 6, ["irritable"], "low mood");
        profile.SetDayNotes(CycleTestDate, "private daily note");
        profile.UpsertFertilitySignal(CycleTestDate, 36.62, OvulationTestResult.Positive, "egg white", hadSex: true, notes: "signal note");
        profile.UpsertFactor(CycleFactorType.HormonalContraception, CycleTestDate.AddDays(-1), endDate: null, notes: "pill");
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(userId.Value, CycleTestDate, CycleTestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("text/csv", result.Value.ContentType);
        Assert.EndsWith(".csv", result.Value.FileName, StringComparison.Ordinal);
        string content = Encoding.UTF8.GetString(result.Value.Content);
        Assert.Contains("RecordType,Date,EndDate,Category", content, StringComparison.Ordinal);
        Assert.Contains("Bleeding,2026-04-01,,Bleeding,,Heavy,8", content, StringComparison.Ordinal);
        Assert.Contains("Symptom,2026-04-01,,Mood,,,6", content, StringComparison.Ordinal);
        Assert.DoesNotContain("irritable", content, StringComparison.Ordinal);
        Assert.DoesNotContain("Profile,", content, StringComparison.Ordinal);
        Assert.DoesNotContain("Factor,", content, StringComparison.Ordinal);
        Assert.DoesNotContain("HormonalContraception", content, StringComparison.Ordinal);
        Assert.DoesNotContain("heavy, painful", content, StringComparison.Ordinal);
        Assert.DoesNotContain("low mood", content, StringComparison.Ordinal);
        Assert.DoesNotContain("private daily note", content, StringComparison.Ordinal);
        Assert.DoesNotContain("FertilitySignal", content, StringComparison.Ordinal);
        Assert.DoesNotContain("signal note", content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportCycle_IncludesConfirmedDatesWithoutExtendingSingleStartsOrPredictingMissingPeriods() {
        var userId = UserId.New();
        var profile = CycleProfile.Create(userId, CycleTestDate.AddDays(-60));
        profile.ConfirmPeriodStart(CycleTestDate.AddDays(-30));
        MenstrualEpisode first = profile.ConfirmPeriodStart(CycleTestDate.AddDays(-1));
        profile.UpdateMenstrualEpisode(first.Id, first.StartDate, CycleTestDate.AddDays(2), excludedFromPredictions: true);
        profile.UpsertBleedingEntry(CycleTestDate.AddDays(10), BleedingType.Bleeding, CycleFlowLevel.Light, painImpact: null, notes: null);
        profile.ConfirmPeriodStart(CycleTestDate.AddDays(28));
        profile.ConfirmPeriodStart(CycleTestDate.AddDays(56));
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(userId.Value, CycleTestDate, CycleTestDate.AddDays(28)),
            CancellationToken.None);

        ResultAssert.Success(result);
        string content = Encoding.UTF8.GetString(result.Value.Content);
        string[] periods = [.. content.Split('\n').Where(line => line.StartsWith("MenstrualEpisode,", StringComparison.Ordinal))];
        Assert.Collection(periods,
            line => Assert.StartsWith("MenstrualEpisode,2026-03-31,2026-04-03,Confirmed,", line, StringComparison.Ordinal),
            line => Assert.StartsWith("MenstrualEpisode,2026-04-29,,Confirmed,", line, StringComparison.Ordinal));
    }

    [Fact]
    public async Task ExportCycle_SensitiveScope_RequiresCurrentPasswordAndIncludesPrivateFields() {
        var user = User.Create("cycle-sensitive-export@example.com", "stored-hash");
        var profile = CycleProfile.Create(user.Id, CycleTestDate);
        profile.GrantConsent(CycleConsentPurpose.FertilitySignals, DateTime.UtcNow);
        profile.UpsertFactor(CycleFactorType.HormonalContraception, CycleTestDate.AddDays(-1), endDate: null, notes: "pill");
        profile.ConfirmPeriodStart(CycleTestDate);
        profile.UpsertSymptomEntry(CycleTestDate, CycleSymptomCategory.Mood, 6, ["irritable"], "low mood");
        profile.UpsertBleedingEntry(CycleTestDate, BleedingType.Bleeding, CycleFlowLevel.Heavy, painImpact: 8, notes: "private, \"quoted\" note");
        profile.UpsertFertilitySignal(CycleTestDate, 36.62, OvulationTestResult.Positive, "egg white", hadSex: true, notes: "signal note");
        IUserCredentialVerificationService credentialVerificationService = Substitute.For<IUserCredentialVerificationService>();
        credentialVerificationService
            .VerifyPasswordAsync(user.Id, "wrong", Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure(UserErrors.InvalidPassword)));
        credentialVerificationService
            .VerifyPasswordAsync(user.Id, "correct-password", Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Success()));
        profile.SetDayNotes(CycleTestDate, "private daily note");
        profile.SetDayNotes(CycleTestDate.AddDays(1), "out-of-range note");
        ExportCycleQueryHandler handler = CreateExportCycleHandler(
            profile,
            CreateCurrentUserAccessService(user),
            credentialVerificationService);

        Result<FileExportResult> invalid = await handler.Handle(
            new ExportCycleQuery(user.Id.Value, CycleTestDate, CycleTestDate, Scope: CycleExportScope.Sensitive, CurrentPassword: "wrong"),
            CancellationToken.None);
        Result<FileExportResult> valid = await handler.Handle(
            new ExportCycleQuery(user.Id.Value, CycleTestDate, CycleTestDate, Scope: CycleExportScope.Sensitive, CurrentPassword: "correct-password"),
            CancellationToken.None);

        ResultAssert.Failure(invalid);
        Assert.Equal("User.InvalidPassword", invalid.Error.Code);
        ResultAssert.Success(valid);
        string content = Encoding.UTF8.GetString(valid.Value.Content);
        Assert.Contains("Profile,2026-04-01,", content, StringComparison.Ordinal);
        Assert.Contains("MenstrualEpisode,2026-04-01,", content, StringComparison.Ordinal);
        Assert.Contains("Symptom,2026-04-01,,Mood,irritable,,6", content, StringComparison.Ordinal);
        Assert.Contains("Factor,2026-03-31,,HormonalContraception", content, StringComparison.Ordinal);
        Assert.Contains("pill", content, StringComparison.Ordinal);
        Assert.Contains("\"private, \"\"quoted\"\" note\"", content, StringComparison.Ordinal);
        Assert.Contains("FertilitySignal", content, StringComparison.Ordinal);
        Assert.Contains("signal note", content, StringComparison.Ordinal);
        Assert.Contains("DayNote,2026-04-01", content, StringComparison.Ordinal);
        Assert.Contains("private daily note", content, StringComparison.Ordinal);
        Assert.DoesNotContain("out-of-range note", content, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportCycle_WithLegacyDateTimes_PreservesCalendarDatesForFileName() {
        var userId = UserId.New();
        var profile = CycleProfile.Create(userId, CycleTestDate);
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(
                userId.Value,
                new DateTime(2026, 5, 3, 21, 0, 0, DateTimeKind.Utc),
                new DateTime(2026, 5, 4, 20, 0, 0, DateTimeKind.Utc),
                timeZoneOffsetMinutes: 240),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Contains("cycle-tracking-2026-05-03-to-2026-05-04.csv", result.Value.FileName, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExportCycle_WithNoCurrentProfile_ReturnsNotFound() {
        var userId = UserId.New();
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile: null, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(userId.Value, CycleTestDate, CycleTestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Cycle.NotFound", result.Error.Code),
            () => Assert.Equal("Cycle with ID 00000000-0000-0000-0000-000000000000 was not found.", result.Error.Message),
            () => Assert.Equal(ErrorKind.NotFound, result.Error.Kind),
            () => Assert.Null(result.Error.Details));
    }

    [Fact]
    public async Task ExportCycle_WithSensitiveScopeAndNoCredentialVerifier_ReturnsConfigurationFailure() {
        var userId = UserId.New();
        var profile = CycleProfile.Create(userId, CycleTestDate);
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(
                userId.Value,
                CycleTestDate,
                CycleTestDate,
                Scope: CycleExportScope.Sensitive,
                CurrentPassword: "password"),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("not configured", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ExportCycle_WithNullUserId_ReturnsFailure() {
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile: null, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(UserId: null, CycleTestDate, CycleTestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task ExportCycle_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("cycle-export-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        ExportCycleQueryHandler handler = CreateExportCycleHandler(
            profile: null,
            CreateCurrentUserAccessService(user));

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(user.Id.Value, CycleTestDate, CycleTestDate.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task ExportCycle_WithDateFromAfterDateTo_ReturnsValidationFailure() {
        var userId = UserId.New();
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile: null, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(userId.Value, TestDate.AddDays(1), TestDate),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task ExportCycle_WithRangeOverOneYear_ReturnsValidationFailure() {
        var userId = UserId.New();
        ExportCycleQueryHandler handler = CreateExportCycleHandler(profile: null, CreateCurrentUserAccessService());

        Result<FileExportResult> result = await handler.Handle(
            new ExportCycleQuery(userId.Value, TestDate, TestDate.AddDays(367)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public void CsvGenerator_WithAutoCalculated_UsesTotals() {
        Meal meal = CreateMeal();

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)]);
        string content = Encoding.UTF8.GetString(csv);

        Assert.Contains("500", content, StringComparison.Ordinal);
        Assert.Contains("30", content, StringComparison.Ordinal);
        Assert.Contains("Breakfast", content, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_WithManualOverride_UsesManualValues() {
        Meal meal = CreateMeal();
        meal.ApplyNutrition(new MealNutritionUpdate(
            500, 30, 20, 60, 5, 0,
            IsAutoCalculated: false,
            ManualCalories: 400, ManualProteins: 25, ManualFats: 15,
            ManualCarbs: 50, ManualFiber: 3, ManualAlcohol: 0));

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)]);
        string content = Encoding.UTF8.GetString(csv);

        Assert.Contains("400", content, StringComparison.Ordinal);
        Assert.Contains("25", content, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("eggs, bacon", "\"eggs, bacon\"")]
    [InlineData("she said \"hello\"", "\"she said \"\"hello\"\"\"")]
    [InlineData("first line\nsecond line", "\"first line\nsecond line\"")]
    public void CsvGenerator_EscapesCommentAsSingleField(string comment, string expectedField) {
        Meal meal = CreateMeal(comment: comment);

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)]);
        string content = Encoding.UTF8.GetString(csv);

        Assert.Contains(expectedField, content, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("=HYPERLINK(\"https://example.invalid\")")]
    [InlineData(" +SUM(1,2)")]
    [InlineData("\t@SUM(1,2)")]
    [InlineData("-1+2")]
    public void CsvGenerator_WithFormulaLikeComment_NeutralizesSpreadsheetInterpretation(string comment) {
        Meal meal = CreateMeal(comment: comment);

        string content = Encoding.UTF8.GetString(DiaryCsvGenerator.Generate([ToReadModel(meal)]));
        string normalizedComment = comment.Trim();

        Assert.Contains($"'{normalizedComment.Replace("\"", "\"\"", StringComparison.Ordinal)}", content, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_WithNoMealType_WritesOther() {
        Meal meal = CreateMeal(mealType: null);

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)]);
        string[] lines = Encoding.UTF8.GetString(csv).Split('\n', StringSplitOptions.RemoveEmptyEntries);

        Assert.True(lines.Length >= 2);
        string dataLine = lines[1];
        Assert.Contains(",Other,", dataLine, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_WithTimeZoneOffset_WritesDisplayDate() {
        Meal meal = CreateMeal(date: new DateTime(2026, 5, 3, 21, 0, 0, DateTimeKind.Utc));

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)], timeZoneOffsetMinutes: 240);
        string content = Encoding.UTF8.GetString(csv);

        Assert.Contains("2026-05-04,Breakfast", content, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_WithInvalidTimeZoneOffset_FallsBackToUtc() {
        Meal meal = CreateMeal(date: new DateTime(2026, 5, 3, 21, 0, 0, DateTimeKind.Utc));

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)], timeZoneOffsetMinutes: 900);
        string content = Encoding.UTF8.GetString(csv);

        Assert.Contains("2026-05-03,Breakfast", content, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_WithUnspecifiedDate_TreatsValueAsUtc() {
        Meal meal = CreateMeal();
        SetMealDate(meal, new DateTime(2026, 5, 3, 21, 0, 0, DateTimeKind.Unspecified));

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)], TimeSpan.FromHours(4));
        string content = Encoding.UTF8.GetString(csv);

        Assert.Contains("2026-05-04,Breakfast", content, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_WithLocalDate_ConvertsValueToUtcBeforeApplyingOffset() {
        var localDate = DateTime.SpecifyKind(new DateTime(2026, 5, 3, 21, 0, 0), DateTimeKind.Local);
        Meal meal = CreateMeal();
        SetMealDate(meal, localDate);

        byte[] csv = DiaryCsvGenerator.Generate([ToReadModel(meal)], TimeSpan.Zero);
        string content = Encoding.UTF8.GetString(csv);
        string expectedDate = localDate.ToUniversalTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        Assert.Contains($"{expectedDate},Breakfast", content, StringComparison.Ordinal);
    }

    [Fact]
    public void CsvGenerator_HasUtf8Bom() {
        byte[] csv = DiaryCsvGenerator.Generate([]);

        Assert.True(csv.Length >= 3);
        Assert.Equal(0xEF, csv[0]);
        Assert.Equal(0xBB, csv[1]);
        Assert.Equal(0xBF, csv[2]);
    }

    private static IMealRepository CreateMealRepository(IReadOnlyList<Meal> meals) =>
        CreateMealRepository(meals, out _);

    private static ISender CreateMealExportReadService(IReadOnlyList<Meal> meals) =>
        RequestTestSender.Create(new ReadMealsForExportQueryHandler(CreateMealRepository(meals)));

    private static IMealRepository CreateMealRepository(
        IReadOnlyList<Meal> meals,
        out Func<(DateTime? DateFrom, DateTime? DateTo)> getLastPeriod) {
        DateTime? lastDateFrom = null;
        DateTime? lastDateTo = null;
        getLastPeriod = () => (lastDateFrom, lastDateTo);

        IMealRepository repository = Substitute.For<IMealRepository>();
        repository
            .GetByPeriodMealProjectionsAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                lastDateFrom = call.ArgAt<DateTime>(1);
                lastDateTo = call.ArgAt<DateTime>(2);
                return Task.FromResult<IReadOnlyList<MealProjectionReadModel>>([.. meals.Select(ToReadModel)]);
            });
        repository
            .GetByPeriodMealProjectionsAsync(
                Arg.Any<UserId>(),
                Arg.Any<DateTime>(),
                Arg.Any<DateTime>(),
                Arg.Any<int>(),
                Arg.Any<bool>(),
                Arg.Any<CancellationToken>())
            .Returns(call => {
                lastDateFrom = call.ArgAt<DateTime>(1);
                lastDateTo = call.ArgAt<DateTime>(2);
                int limit = call.ArgAt<int>(3);
                return Task.FromResult<IReadOnlyList<MealProjectionReadModel>>([.. meals.Select(ToReadModel).Take(limit)]);
            });

        return repository;
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User? user = null) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.Arg<UserId>();
                Error? error = user switch {
                    null => null,
                    { Id: var id } when id != userId => AuthenticationErrors.InvalidToken,
                    { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                    _ => null,
                };
                return Task.FromResult(error);
            });

        return service;
    }

    private static ICycleReadModelRepository CreateCycleRepository(CycleProfile? profile) {
        ICycleReadModelRepository repository = Substitute.For<ICycleReadModelRepository>();
        repository
            .GetCurrentReadModelAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.ArgAt<UserId>(0);
                return Task.FromResult(profile is null || profile.UserId != userId ? null : ToReadModel(profile));
            });

        return repository;
    }

    private static CycleProfileReadModel ToReadModel(CycleProfile profile) =>
        new(
            profile.Id.Value,
            profile.UserId.Value,
            profile.Mode,
            profile.Confidence,
            profile.TrackingStartDate,
            profile.AverageCycleLength,
            profile.AveragePeriodLength,
            profile.LutealLength,
            profile.IsRegular,
            profile.IsOnboardingComplete,
            profile.ShowFertilityEstimates,
            profile.DiscreetNotifications,
            profile.Notes,
            [.. profile.BleedingEntries.Select(static entry => new BleedingEntryReadModel(
                entry.Id.Value,
                entry.CycleProfileId.Value,
                entry.Date,
                entry.Type,
                entry.Flow,
                entry.PainImpact,
                entry.Notes))],
            [.. profile.SymptomEntries.Select(static entry => new CycleSymptomEntryReadModel(
                entry.Id.Value,
                entry.CycleProfileId.Value,
                entry.Date,
                entry.Category,
                entry.Intensity,
                entry.Tags,
                entry.Note))],
            [.. profile.Factors.Select(static factor => new CycleFactorReadModel(
                factor.Id.Value,
                factor.CycleProfileId.Value,
                factor.Type,
                factor.StartDate,
                factor.EndDate,
                factor.Notes))],
            [.. profile.FertilitySignals.Select(static signal => new FertilitySignalReadModel(
                signal.Id.Value,
                signal.CycleProfileId.Value,
                signal.Date,
                signal.BasalBodyTemperatureCelsius,
                signal.OvulationTestResult,
                signal.CervicalFluid,
                signal.HadSex,
                signal.Notes))],
            MenstrualEpisodes: [.. profile.MenstrualEpisodes.Select(static episode => new MenstrualEpisodeReadModel(
                episode.Id.Value, episode.CycleProfileId.Value, episode.StartDate, episode.EndDate, episode.Status,
                episode.ExcludedFromPredictions))],
            Consents: [.. profile.Consents.Select(static consent => new CycleConsentReadModel(
                consent.Id.Value,
                consent.CycleProfileId.Value,
                consent.Purpose,
                consent.GrantedAtUtc,
                consent.RevokedAtUtc))],
            DayNotes: [.. profile.DayNotes.Select(note => new CycleDayNoteReadModel(note.Id.Value, note.CycleProfileId.Value, note.Date, note.Notes))]);

    private static ExportCycleQueryHandler CreateExportCycleHandler(
        CycleProfile? profile,
        ICurrentUserAccessService currentUserAccessService,
        IUserCredentialVerificationService? credentialVerificationService = null) {
        IUserLocalDayReader calendar = Substitute.For<IUserLocalDayReader>();
        calendar.GetCurrentDayAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(CycleTestDate.AddDays(60));
        return new ExportCycleQueryHandler(
            RequestTestSender.Create(new GetCurrentCycleQueryHandler(CreateCycleRepository(profile), currentUserAccessService, calendar, TimeProvider.System)),
            currentUserAccessService,
            credentialVerificationService);
    }

    private static IDiaryPdfGenerator CreatePdfGenerator(
        out Func<(string? Locale, int? TimeZoneOffsetMinutes, string? ReportOrigin)> getLastCall) {
        string? lastLocale = null;
        int? lastTimeZoneOffsetMinutes = null;
        string? lastReportOrigin = null;
        getLastCall = () => (lastLocale, lastTimeZoneOffsetMinutes, lastReportOrigin);

        IDiaryPdfGenerator generator = Substitute.For<IDiaryPdfGenerator>();
        generator
            .GenerateAsync(
                Arg.Any<IReadOnlyList<MealProjectionReadModel>>(),
                Arg.Any<DateTime>(),
                Arg.Any<DateTime>(),
                Arg.Any<string?>(),
                Arg.Any<int?>(),
                Arg.Any<string?>(),
                Arg.Any<CancellationToken>(),
                Arg.Any<TimeZoneInfo?>())
            .Returns(call => {
                lastLocale = call.ArgAt<string?>(3);
                lastTimeZoneOffsetMinutes = call.ArgAt<int?>(4);
                lastReportOrigin = call.ArgAt<string?>(5);
                return Task.FromResult<byte[]>([0x25, 0x50, 0x44, 0x46]); // %PDF magic bytes
            });

        return generator;
    }

    private static void SetMealDate(Meal meal, DateTime date) {
        typeof(Meal)
            .GetProperty(nameof(Meal.Date))!
            .SetValue(meal, date);
    }
}
