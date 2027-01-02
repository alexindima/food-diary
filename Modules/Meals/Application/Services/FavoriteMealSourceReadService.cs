using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Services;

public sealed class FavoriteMealSourceReadService(IMealProjectionReadRepository mealRepository) : IFavoriteMealSourceReadService {
    public Task<IReadOnlyDictionary<MealId, string>> GetRevisionsAsync(
        UserId userId, IReadOnlyCollection<MealId> mealIds, CancellationToken cancellationToken) =>
        mealRepository.GetRevisionsAsync(userId, mealIds, cancellationToken);

    public async Task<Result<FavoriteMealSourceModel>> GetAccessibleAsync(UserId userId, MealId mealId, CancellationToken cancellationToken) {
        FavoriteMealSourceModel? source = await GetAsync(userId, mealId, cancellationToken);
        return source is null
            ? Result.Failure<FavoriteMealSourceModel>(MealErrors.NotFound(mealId.Value))
            : Result.Success(source);
    }
    public async Task<FavoriteMealSourceModel?> GetAsync(
        UserId userId,
        MealId mealId,
        CancellationToken cancellationToken) {
        MealSummaryReadModel? meal = await mealRepository.GetSummaryAsync(
            mealId,
            userId,
            cancellationToken);

        return meal is null
            ? null
            : new FavoriteMealSourceModel(
                meal.Date,
                meal.MealType?.ToString(),
                meal.TotalCalories,
                meal.TotalProteins,
                meal.TotalFats,
                meal.TotalCarbs,
                meal.ItemCount) {
                    TotalFiber = meal.TotalFiber,
                    UnknownNutrients = ProductNutrientFields.Format(meal.UnknownNutrients),
                };
    }
}
