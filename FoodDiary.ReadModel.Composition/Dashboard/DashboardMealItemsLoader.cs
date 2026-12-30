using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.ReadModel.Composition.Dashboard;

internal sealed class DashboardMealItemsLoader(IMealItemDisplayReadService reader) {
    public async Task<ILookup<MealId, DashboardMealItemReadModel>> LoadAsync(
        UserId userId, IReadOnlyCollection<MealId> mealIds, CancellationToken cancellationToken) {
        IReadOnlyList<MealItemDisplayReadModel> items = await reader.GetByMealIdsAsync(userId, mealIds, cancellationToken);
        return items.Select(item => new DashboardMealItemReadModel(
            item.Id,
            item.MealId,
            item.Amount,
            item.ProductId,
            item.ProductName,
            item.ProductImageUrl,
            item.ProductBaseUnit,
            item.ProductBaseAmount,
            item.ProductCaloriesPerBase,
            item.ProductProteinsPerBase,
            item.ProductFatsPerBase,
            item.ProductCarbsPerBase,
            item.ProductFiberPerBase,
            item.ProductAlcoholPerBase,
            item.ProductQualityScore,
            item.ProductQualityGrade,
            item.RecipeId,
            item.RecipeName,
            item.RecipeImageUrl,
            item.RecipeServings,
            item.RecipeTotalCalories,
            item.RecipeTotalProteins,
            item.RecipeTotalFats,
            item.RecipeTotalCarbs,
            item.RecipeTotalFiber,
            item.RecipeTotalAlcohol,
            item.SourceAiItemId,
            item.Origin) {
            RecipeTotalGrams = item.RecipeTotalGrams,
            ProductMeasurementRevision = item.ProductMeasurementRevision,
            UnknownNutrients = item.UnknownNutrients,
        })
            .ToLookup(item => new MealId(item.MealId));
    }
}
