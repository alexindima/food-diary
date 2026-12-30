using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealProjectionReadRepository {
    Task<IReadOnlyDictionary<MealId, string>> GetRevisionsAsync(
        UserId userId, IReadOnlyCollection<MealId> mealIds, CancellationToken cancellationToken);

    Task<MealSummaryReadModel?> GetSummaryAsync(MealId id, UserId userId, CancellationToken cancellationToken);

    Task<IReadOnlyList<MealDaySummary>> GetDaySummariesAsync(
        UserId userId, IReadOnlyCollection<DateOnly> dates, TimeZoneInfo timeZone,
        CancellationToken cancellationToken = default);

    /// <summary>Returns null instead of a partial day if the projection exceeds the diary read budget.</summary>
    Task<MealDiaryPage?> GetDiaryPageAsync(
        UserId userId, int page, int limit, MealQueryFilters filters, string? search, TimeZoneInfo? groupByDayZone,
        CancellationToken cancellationToken);

    Task<(IReadOnlyList<MealProjectionReadModel> Items, int TotalItems)> GetPagedMealProjectionsAsync(
        UserId userId,
        int page,
        int limit,
        MealQueryFilters filters,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<MealProjectionReadModel>> GetByPeriodMealProjectionsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<MealProjectionReadModel>> GetByPeriodMealProjectionsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        int limit,
        bool dateToExclusive,
        CancellationToken cancellationToken = default);

    Task<MealProjectionReadModel?> GetByIdMealProjectionAsync(
        MealId id,
        UserId userId,
        CancellationToken cancellationToken = default);
}
