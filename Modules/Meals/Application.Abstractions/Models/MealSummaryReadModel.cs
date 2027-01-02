using System.Linq.Expressions;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record MealSummaryReadModel(
    DateTime Date,
    MealType? MealType,
    double TotalCalories,
    double TotalProteins,
    double TotalFats,
    double TotalCarbs,
    int ItemCount) {
    public MealId Id { get; init; }
    public string? ImageUrl { get; init; }
    public double TotalFiber { get; init; }
    public ProductNutrient UnknownNutrients { get; init; }

    // A scalar per meal, independent of how many ingredient rows or AI sessions it has.
    // Manual totals override incomplete ingredients, just as in diary day summaries.
    public static Expression<Func<Meal, MealSummaryReadModel>> Projection { get; } = meal => new MealSummaryReadModel(
        meal.Date, meal.MealType, meal.TotalCalories, meal.TotalProteins, meal.TotalFats, meal.TotalCarbs,
        meal.Items.Count + meal.AiSessions.SelectMany(session => session.Items).Count(item => item.Resolution != MealAiItemResolution.Rejected)) {
            Id = meal.Id,
            ImageUrl = meal.ImageUrl,
            TotalFiber = meal.TotalFiber,
            UnknownNutrients = !meal.IsNutritionAutoCalculated ? ProductNutrient.None :
                (meal.Items.Any(item => item.SnapshotBaseAmount == null || item.SnapshotCaloriesPerBase == null ||
                    (item.SnapshotUnknownNutrients & ProductNutrient.Calories) != ProductNutrient.None) ? ProductNutrient.Calories : ProductNutrient.None) |
                (meal.Items.Any(item => item.SnapshotBaseAmount == null || item.SnapshotProteinsPerBase == null ||
                    (item.SnapshotUnknownNutrients & ProductNutrient.Proteins) != ProductNutrient.None) ? ProductNutrient.Proteins : ProductNutrient.None) |
                (meal.Items.Any(item => item.SnapshotBaseAmount == null || item.SnapshotFatsPerBase == null ||
                    (item.SnapshotUnknownNutrients & ProductNutrient.Fats) != ProductNutrient.None) ? ProductNutrient.Fats : ProductNutrient.None) |
                (meal.Items.Any(item => item.SnapshotBaseAmount == null || item.SnapshotCarbsPerBase == null ||
                    (item.SnapshotUnknownNutrients & ProductNutrient.Carbs) != ProductNutrient.None) ? ProductNutrient.Carbs : ProductNutrient.None) |
                (meal.Items.Any(item => item.SnapshotBaseAmount == null || item.SnapshotFiberPerBase == null ||
                    (item.SnapshotUnknownNutrients & ProductNutrient.Fiber) != ProductNutrient.None) ? ProductNutrient.Fiber : ProductNutrient.None) |
                (meal.Items.Any(item => item.SnapshotBaseAmount == null || item.SnapshotAlcoholPerBase == null ||
                    (item.SnapshotUnknownNutrients & ProductNutrient.Alcohol) != ProductNutrient.None) ? ProductNutrient.Alcohol : ProductNutrient.None),
        };
}
