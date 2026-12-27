using System.Globalization;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Tdee.Application.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Tdee.Contracts.Queries.GetTdeeInsight;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalorieTotals;
using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightEntries;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Tdee.Contracts.Models;
using FoodDiary.Modules.Tdee.Application.Services;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;

namespace FoodDiary.Modules.Tdee.Application.Queries.GetTdeeInsight;

public sealed class GetTdeeInsightQueryHandler(
    IUserTdeeProfileReadService userProfileReadService,
    ISender sender,
    IMealDailyCalorieReadService statisticsReadService,
    TimeProvider dateTimeProvider,
    ICurrentUserAccessService currentUserAccessService,
    IUserLocalDayReader calendar)
    : IQueryHandler<GetTdeeInsightQuery, Result<TdeeInsightModel>> {
    private const int AnalysisPeriodDays = TdeeMeasurementSnapshot.AnalysisPeriodDays;

    public async Task<Result<TdeeInsightModel>> Handle(
        GetTdeeInsightQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<TdeeInsightModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        TimeZoneInfo zone;
        // A dashboard supplies its selected day. Its legacy requests without a zone use UTC.
        if (query.CurrentDate is null && string.IsNullOrWhiteSpace(query.TimeZoneId) && query.TimeZoneOffsetMinutes is null) {
            zone = await calendar.GetTimeZoneAsync(userId, cancellationToken);
        } else if (!LocalCalendar.TryResolve(query.TimeZoneId, query.TimeZoneOffsetMinutes, out zone)) {
            return Result.Failure<TdeeInsightModel>(Errors.Validation.Invalid(nameof(query.TimeZoneId), "Unknown time zone."));
        }
        DateOnly calendarDate = query.CurrentDate ?? LocalCalendar.DateAt(dateTimeProvider.GetUtcNow().UtcDateTime, zone);
        DateTime today;
        DateTime periodStart;
        DateTime nutritionStart;
        DateTime nutritionEnd;
        try {
            today = calendarDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            periodStart = today.AddDays(-AnalysisPeriodDays);
            nutritionStart = LocalCalendar.StartOfDayUtc(calendarDate.AddDays(-AnalysisPeriodDays), zone);
            nutritionEnd = LocalCalendar.StartOfDayUtc(calendarDate.AddDays(1), zone).AddTicks(-1);
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<TdeeInsightModel>(Errors.Validation.Invalid(nameof(query.CurrentDate), "Date range is outside supported boundaries."));
        }

        TdeeMeasurementSnapshot? measurements = query.Measurements;
        if (measurements is not null && (measurements.UserId != userId.Value || measurements.EndDate != calendarDate)) {
            return Result.Failure<TdeeInsightModel>(Errors.Validation.Invalid(nameof(query.Measurements), "Measurements must match the user and selected date."));
        }

        IReadOnlyList<TdeeWeightSample> samples = measurements?.Weights ??
            await ReadWeightsAsync(userId, periodStart, today, cancellationToken);
        double? currentWeightKg = samples.Count == 0 ? null : samples[^1].WeightKg;
        Result<TdeeUserProfile> profileResult = await GetProfileAsync(userId, currentWeightKg, cancellationToken);
        if (profileResult.IsFailure) {
            return Result.Failure<TdeeInsightModel>(profileResult.Error);
        }
        TdeeUserProfile profile = profileResult.Value;

        // A profile fallback before the window must not affect tracking or the adaptive estimate.
        TdeeWeightSample[] weights = [.. samples.Where(sample => sample.Date >= periodStart && sample.Date <= today)];
        Result<IReadOnlyList<MealDailyCalories>> dailyCaloriesResult = await statisticsReadService.GetDailyCaloriesAsync(
            userId,
            nutritionStart,
            nutritionEnd,
            cancellationToken, zone);
        if (dailyCaloriesResult.IsFailure) {
            return Result.Failure<TdeeInsightModel>(dailyCaloriesResult.Error);
        }

        double? bmr = profile.Bmr?.Value;
        double? estimatedTdee = profile.EstimatedTdee?.Value;

        IReadOnlyDictionary<DateTime, double> dailyCalories = ToDailyCalories(dailyCaloriesResult.Value);
        double exerciseCalories = 0;
        if (TdeeCalculator.HasSufficientData(weights, dailyCalories.Count, AnalysisPeriodDays)) {
            exerciseCalories = measurements?.ExerciseCalories ??
                (await sender.Send(new ReadExerciseCalorieTotalsQuery(userId, periodStart, today), cancellationToken)).Period;
        }
        AdaptiveTdeeResult adaptiveResult = TdeeCalculator.CalculateFromMeasurements(weights, dailyCalories, AnalysisPeriodDays, exerciseCalories);

        double? effectiveTdee = adaptiveResult.HasData ? adaptiveResult.AdaptiveTdee : estimatedTdee;
        double? suggestedTarget = effectiveTdee.HasValue
            ? TdeeCalculator.SuggestCalorieTargetForProfile(EstimatedDailyEnergyKcal.FromOptional(effectiveTdee)!, profile.Weight, profile.DesiredWeight)
            : null;

        string? hint = TdeeCalculator.GetGoalAdjustmentHintForProfile(
            EstimatedDailyEnergyKcal.FromOptional(effectiveTdee), profile.DailyCalorieTarget, profile.Weight, profile.DesiredWeight);

        return Result.Success(new TdeeInsightModel(
            EstimatedTdee: estimatedTdee,
            AdaptiveTdee: adaptiveResult.AdaptiveTdee,
            Bmr: bmr,
            SuggestedCalorieTarget: suggestedTarget,
            CurrentCalorieTarget: profile.DailyCalorieTarget?.Value,
            WeightTrendPerWeek: adaptiveResult.WeightTrendPerWeek,
            Confidence: adaptiveResult.HasData ? adaptiveResult.Confidence : TdeeConfidence.None,
            DataDaysUsed: adaptiveResult.DataDaysUsed,
            GoalAdjustmentHint: hint,
            GoalsRevision: profile.GoalsRevision,
            Tracking: BuildTracking(calendarDate, periodStart, dailyCalories, weights)));
    }

    private async Task<IReadOnlyList<TdeeWeightSample>> ReadWeightsAsync(
        UserId userId, DateTime start, DateTime end, CancellationToken cancellationToken) {
        IReadOnlyList<WeightEntryModel> entries = await sender.Send(
            new ReadWeightEntriesQuery(userId, start, end, Limit: null, Descending: false), cancellationToken);
        if (entries.Count == 0) {
            entries = await sender.Send(
                new ReadWeightEntriesQuery(userId, DateFrom: null, DateTo: end, Limit: 1, Descending: true), cancellationToken);
        }
        return [.. entries.Select(entry => new TdeeWeightSample(entry.Date, entry.WeightKg))];
    }

    private static IReadOnlyDictionary<DateTime, double> ToDailyCalories(IReadOnlyList<MealDailyCalories> buckets) =>
        buckets
            .Where(static bucket => bucket.TotalCalories > 0)
            .ToDictionary(static bucket => bucket.Date.Date, static bucket => bucket.TotalCalories);

    private static TdeeTrackingModel BuildTracking(
        DateOnly endDate,
        DateTime periodStart,
        IReadOnlyDictionary<DateTime, double> dailyCalories,
        IReadOnlyList<TdeeWeightSample> weights) {
        // Both endpoints count. A 28-day span covers 29 calendar dates.
        bool[] nutritionDays = new bool[AnalysisPeriodDays + 1];
        int[] weightCounts = new int[nutritionDays.Length];
        for (int day = 0; day < nutritionDays.Length; day++) {
            nutritionDays[day] = dailyCalories.ContainsKey(periodStart.AddDays(day));
        }
        foreach (TdeeWeightSample weight in weights) {
            int day = (weight.Date.Date - periodStart).Days;
            if (day >= 0 && day < weightCounts.Length) {
                weightCounts[day]++;
            }
        }

        return new TdeeTrackingModel(
            endDate, nutritionDays, weightCounts,
            RequiredNutritionDays: TdeeCalculator.MinDaysForAdaptive,
            RequiredWeightEntries: TdeeCalculator.MinWeightEntries,
            RequiredWeightSpanDays: TdeeCalculator.MinDaysForAdaptive);
    }

    private async Task<Result<TdeeUserProfile>> GetProfileAsync(UserId userId, double? currentWeightKg, CancellationToken cancellationToken = default) {
        Result<UserTdeeProfileModel> profileResult = await userProfileReadService
            .GetTdeeProfileWithWeightAsync(userId, currentWeightKg, cancellationToken);
        if (profileResult.IsFailure) {
            return Result.Failure<TdeeUserProfile>(profileResult.Error);
        }

        UserTdeeProfileModel profile = profileResult.Value;
        return Result.Success(new TdeeUserProfile(
            BasalEnergyKcal.FromOptional(profile.Bmr),
            EstimatedDailyEnergyKcal.FromOptional(profile.EstimatedTdee),
            CalculationMeasuredWeight.FromOptionalStoredValue(profile.WeightKg),
            CalculationDesiredWeight.FromOptionalStoredValue(profile.DesiredWeightKg),
            DailyCalorieTargetKcal.FromOptional(profile.DailyCalorieTarget),
            profile.GoalRevision.ToString(CultureInfo.InvariantCulture)));
    }
}
