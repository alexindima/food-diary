using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewShoppingList;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;

public static class PlannedIngredientHttpMappings {
    public static PreviewShoppingListQuery ToPreviewShoppingListQuery(this Guid userId, Guid id, int? fromDay, int? dayCount) =>
        new(userId, id, fromDay, dayCount);

    public static IReadOnlyList<PlannedIngredientHttpResponse> ToHttpResponse(this IReadOnlyList<PlannedIngredientModel> values) =>
        [.. values.Select(item => new PlannedIngredientHttpResponse(item.Name, item.Amount, item.Unit, item.Note))];
}
