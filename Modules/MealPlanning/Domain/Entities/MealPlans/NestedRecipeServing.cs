using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed record NestedRecipeServing(RecipeId Id, double Servings, string? PublicName, string? PublicUnit);
