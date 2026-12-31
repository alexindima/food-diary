using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class MealRepeater {
    public static bool IsValidServings(double servings) =>
        servings is >= 0.25 and <= 5 && servings % 0.25 == 0;

    public static async Task<Result<Meal>> CreateAsync(
        Meal source, DateTime targetDate, MealType? mealType, double servings,
        IMealNutritionService nutrition, CancellationToken cancellationToken) {
        if (source.Items.Any(item => item.Amount * servings is not (> 0 and <= 1_000_000))) {
            return Result.Failure<Meal>(Errors.Validation.Invalid("Servings", "Invalid scaled item amount."));
        }

        if (source.Items.Count == 0 && source.AiSessions.Count > 0 &&
            !source.AiSessions.Any(session => session.Items.Any(item => MealContents.CountsAsFood(item.Resolution)))) {
            return Result.Failure<Meal>(Errors.Validation.Required("Items"));
        }

        var meal = Meal.Create(source.UserId, targetDate, mealType);
        CopyItems(source, meal, servings);
        if (!TryCopyAiSessions(source, meal, servings)) {
            return Result.Failure<Meal>(Errors.Validation.Invalid("Servings", "Invalid scaled AI item."));
        }

        Meal? legacySource = source.Items.Any(i => i.IsRecipe && !i.HasNutritionSnapshot) ? source : null;
        Result result = await MealNutritionApplier.ApplyAsync(
            meal, source.UserId, nutrition, ScaleNutrition(source, servings), legacySource, cancellationToken);
        return result.IsFailure ? Result.Failure<Meal>(result.Error) : Result.Success(meal);
    }

    private static void CopyItems(Meal sourceMeal, Meal newMeal, double servings) {
        foreach (MealItem item in sourceMeal.Items) {
            MealItem? copiedItem = null;
            if (item.ProductId.HasValue) {
                copiedItem = newMeal.AddProduct(item.ProductId.Value, ProductUnitQuantity.FromUnits(item.Amount * servings));
            } else if (item.RecipeId.HasValue) {
                copiedItem = newMeal.AddRecipe(item.RecipeId.Value, RecipeServingQuantity.FromServings(item.Amount * servings));
            }

            copiedItem?.CopySourceAndSnapshotFrom(item);
            copiedItem?.ApplySource(sourceAiItemId: null, item.Origin);
        }
    }

    private static bool TryCopyAiSessions(Meal sourceMeal, Meal newMeal, double servings) {
        foreach (MealAiSession session in sourceMeal.AiSessions) {
            List<MealAiItemData> items = [];
            foreach (MealAiItem item in session.Items.Where(item => MealContents.CountsAsFood(item.Resolution))) {
                if (!MealAiItemData.TryCreate(
                    item.NameEn, item.NameLocal, item.Amount * servings, item.Unit,
                    item.Calories * servings, item.Proteins * servings, item.Fats * servings,
                    item.Carbs * servings, item.Fiber * servings, item.Alcohol * servings,
                    item.Confidence, item.Resolution, out MealAiItemData? scaled, out _) || scaled is null) {
                    return false;
                }

                items.Add(scaled);
            }

            if (items.Count > 0) {
                newMeal.AddAiSession(imageAssetId: null, session.Source, newMeal.Date, notes: null, items);
            }
        }

        return true;
    }

    private static MealNutritionInput ScaleNutrition(Meal source, double servings) => source.IsNutritionAutoCalculated
        ? MealNutritionInput.Automatic
        : new MealNutritionInput(
            IsNutritionAutoCalculated: false,
            source.ManualCalories * servings,
            source.ManualProteins * servings,
            source.ManualFats * servings,
            source.ManualCarbs * servings,
            source.ManualFiber * servings,
            source.ManualAlcohol * servings);
}
