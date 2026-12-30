using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Queries.ReadMealFavoritesOverview;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Common.Time;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Meals.Application.Queries.GetMealsOverview;

public sealed class GetMealsOverviewQueryHandler(
    IMealProjectionReadRepository mealRepository, ISender sender,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots,
    IUserDailyGoalsReadService dailyGoals)
    : IQueryHandler<GetMealsOverviewQuery, Result<MealOverviewModel>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 32);

    public async Task<Result<MealOverviewModel>> Handle(
        GetMealsOverviewQuery request,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            request.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<MealOverviewModel>(userIdResult);
        }

        if (!LocalCalendar.TryResolve(request.TimeZoneId, request.TimeZoneOffsetMinutes, out TimeZoneInfo timeZone)) {
            return Result.Failure<MealOverviewModel>(Errors.Validation.Invalid(nameof(request.TimeZoneId), "Invalid time zone."));
        }
        if (!GetMealsOverviewQueryValidator.CanResolveRange(request.DiaryDate, 1) ||
            !GetMealsOverviewQueryValidator.CanResolveRange(request.StripStart, GetMealsOverviewQueryValidator.StripLength)) {
            return Result.Failure<MealOverviewModel>(Errors.Validation.Invalid(nameof(request.DiaryDate), "Invalid diary period."));
        }
        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => GetOverviewAsync(userIdResult.Value, request, timeZone, token), cancellationToken);
    }

    private static MealQueryFilters CreateFilters(GetMealsOverviewQuery request, TimeZoneInfo timeZone) {
        DateTime? normalizedFrom;
        DateTime? normalizedTo;
        if (request.DiaryDate is { } date) {
            normalizedFrom = LocalCalendar.StartOfDayUtc(date, timeZone);
            normalizedTo = LocalCalendar.StartOfDayUtc(date.AddDays(1), timeZone);
        } else {
            normalizedFrom = request.DateFrom.HasValue ? UtcDateNormalizer.NormalizeInstantPreservingUnspecifiedAsUtc(request.DateFrom.Value) : null;
            normalizedTo = request.DateTo.HasValue ? UtcDateNormalizer.NormalizeInstantPreservingUnspecifiedAsUtc(request.DateTo.Value) : null;
        }
        return new MealQueryFilters(
            normalizedFrom,
            normalizedTo,
            ParseMealTypes(request.MealTypes),
            request.CaloriesFrom,
            request.CaloriesTo,
            request.HasImage,
            request.HasAiSession,
            request.DiaryDate.HasValue || request.DateToExclusive);
    }

    private static MealType[]? ParseMealTypes(IReadOnlyCollection<string>? values) =>
        EnumFilterParser.ParseMany<MealType>(values);

    private async Task<Result<MealOverviewModel>> GetOverviewAsync(
        UserId userId, GetMealsOverviewQuery request, TimeZoneInfo timeZone,
        CancellationToken cancellationToken) {
        int page = request.DiaryDate.HasValue ? 1 : PaginationPolicy.NormalizePage(request.Page);
        int limit = request.DiaryDate.HasValue ? 1 : PaginationPolicy.NormalizePageSize(request.Limit, defaultPageSize: 1);
        int favoriteLimit = Math.Clamp(request.FavoriteLimit, 0, 50);
        MealQueryFilters filters = CreateFilters(request, timeZone);
        bool groupByDay = request.DiaryDate.HasValue || request.GroupByDay;
        IReadOnlyList<MealProjectionReadModel> items;
        int totalItems;
        if (groupByDay || !string.IsNullOrWhiteSpace(request.Search)) {
            MealDiaryPage? diaryPage = await mealRepository.GetDiaryPageAsync(
                userId, page, limit, filters, request.Search?.Trim(), groupByDay ? timeZone : null, cancellationToken);
            if (diaryPage is null) {
                return Result.Failure<MealOverviewModel>(Errors.Validation.Invalid(nameof(request.Limit), "Too many entries for this diary page."));
            }
            (items, totalItems) = diaryPage;
        } else {
            (items, totalItems) = await mealRepository.GetPagedMealProjectionsAsync(userId, page, limit, filters, cancellationToken);
        }

        (IReadOnlyList<MealFavoriteMealModel> favoriteItems, int favoriteCount) =
            request.IncludeFavorites
                ? await sender.Send(new ReadMealFavoritesOverviewQuery(userId, favoriteLimit), cancellationToken)
                : (Array.Empty<MealFavoriteMealModel>(), 0);
        IReadOnlyDictionary<MealId, FavoriteMealId> favoritesByMealId = await MealReadSupport.GetFavoritesByMealIdAsync(sender,
            userId,
            items,
            cancellationToken);

        var allMeals = MealReadSupport.ToPagedResponse(items, favoritesByMealId, page, limit, totalItems);

        DateOnly[] dates = request.DiaryDate is { } selected
            ? [selected]
            : [.. items.Select(item => LocalCalendar.DateAt(item.Date, timeZone)).Distinct()];
        DateOnly[] strip = request.StripStart is { } start
            ? [.. Enumerable.Range(0, GetMealsOverviewQueryValidator.StripLength).Select(start.AddDays)]
            : [];
        var overview = new MealOverviewModel(allMeals, favoriteItems, favoriteCount);
        if (dates.Length == 0 && strip.Length == 0) {
            return Result.Success(overview);
        }
        IReadOnlyList<MealDaySummary> summaries = await mealRepository.GetDaySummariesAsync(
            userId, [.. dates.Union(strip)], timeZone, cancellationToken);
        var byDate = summaries.ToDictionary(day => day.Date);
        overview = overview with { DatesWithMeals = [.. strip.Where(byDate.ContainsKey)] };
        if (dates.Length == 0) {
            return Result.Success(overview);
        }
        IReadOnlyDictionary<DateOnly, UserDailyGoals> targets = await dailyGoals.GetDailyGoalsAsync(userId, dates, cancellationToken);
        return Result.Success(overview with {
            DaySummaries = [.. dates.Select(date => byDate.GetValueOrDefault(date) ?? new MealDaySummary(date, 0, 0, 0, 0, 0, 0))
                .Select(day => targets.TryGetValue(day.Date, out UserDailyGoals? goal)
                ? day with {
                    CalorieGoal = goal.CalorieSchedule.GetTargetForDate(day.Date.ToDateTime(TimeOnly.MinValue)),
                    ProteinGoal = goal.ProteinTarget,
                    FatGoal = goal.FatTarget,
                    CarbGoal = goal.CarbTarget,
                    FiberGoal = goal.FiberTarget,
                }
                : day)],
        });
    }
}
