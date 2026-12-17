using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

internal readonly record struct ShoppingListIngredientKey(ProductId? ProductId, string? Name, string? Unit) {
    public static ShoppingListIngredientKey From(MealPlanRecipeIngredientSnapshot ingredient) =>
        new(ingredient.ProductId, ingredient.ProductId.HasValue ? null : ingredient.Name,
            ingredient.BaseUnit?.ToString() ?? ingredient.PublishedUnit);
}
