using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Recipes.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[ExcludeFromCodeCoverage]
internal static class InitialBaselineRecipeFixture {
    // Historical databases lack the cooked weight column from the current Recipe mapping.
    public static async Task InsertAsync(FoodDiaryDbContext context, params Recipe[] recipes) {
        foreach (Recipe recipe in recipes) {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "Recipes" ("Id", "UserId", "Name", "LanguageConfirmed", "Servings",
                    "MissingIngredientCount", "IsNutritionAutoCalculated", "CreatedOnUtc",
                    "ManualCalories", "ManualProteins", "ManualFats", "ManualCarbs", "ManualFiber", "ManualAlcohol")
                VALUES ({recipe.Id.Value}, {recipe.UserId.Value}, {recipe.Name}, {recipe.LanguageConfirmed}, {recipe.Servings},
                    {recipe.MissingIngredientCount}, {recipe.IsNutritionAutoCalculated}, {recipe.CreatedOnUtc},
                    {recipe.ManualCalories}, {recipe.ManualProteins}, {recipe.ManualFats}, {recipe.ManualCarbs},
                    {recipe.ManualFiber}, {recipe.ManualAlcohol})
                """);
        }
    }
}
