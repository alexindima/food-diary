using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Recipes.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class RecordedRecipeServing {
    // Diary snapshots store the nutrition and weight of one serving, even for multi-serving recipes.
    public static string Revision(MealItem item) => RecipeServingRevision.Create(item.RecipeId!.Value.Value, 1,
        item.SnapshotCaloriesPerBase, item.SnapshotProteinsPerBase, item.SnapshotFatsPerBase,
        item.SnapshotCarbsPerBase, item.SnapshotFiberPerBase, item.SnapshotAlcoholPerBase,
        item.SnapshotUnknownNutrients, item.SnapshotRecipeGramsPerServing);
}
