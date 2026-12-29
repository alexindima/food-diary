using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[ExcludeFromCodeCoverage]
internal static class InitialBaselineMealFixture {
    // The historical schemas used by these migrations predate meal plan attribution.
    public static async Task InsertAsync(FoodDiaryDbContext context, params Meal[] meals) {
        foreach (Meal meal in meals) {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "Meals" ("Id", "UserId", "Date", "CreatedOnUtc",
                    "PreMealSatietyLevel", "PostMealSatietyLevel", "IsNutritionAutoCalculated",
                    "TotalCalories", "TotalProteins", "TotalFats", "TotalCarbs", "TotalFiber", "TotalAlcohol")
                VALUES ({meal.Id.Value}, {meal.UserId.Value}, {meal.Date}, {meal.CreatedOnUtc},
                    {meal.PreMealSatietyLevel}, {meal.PostMealSatietyLevel}, {meal.IsNutritionAutoCalculated},
                    {meal.TotalCalories}, {meal.TotalProteins}, {meal.TotalFats}, {meal.TotalCarbs}, {meal.TotalFiber}, {meal.TotalAlcohol})
                """);
        }
    }
}
