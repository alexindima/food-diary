using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class MealRepeater {
    public static bool IsValidServings(double servings) =>
        servings is >= 0.25 and <= 5 && servings % 0.25 == 0;

    public static Task<Result<Meal>> CreateAsync(
        Meal source, DateTime targetDate, MealType? mealType, double servings,
        IMealNutritionService nutrition, CancellationToken cancellationToken) =>
        CreateAsync(source, targetDate, mealType, servings, nutrition, selection: null, existing: [], cancellationToken);

    public static async Task<Result<Meal>> CreateAsync(
        Meal source, DateTime targetDate, MealType? mealType, double servings,
        IMealNutritionService nutrition, IReadOnlyDictionary<Guid, double>? selection,
        IReadOnlyList<MealComposition> existing, CancellationToken cancellationToken) {
        if (selection is not null && (!source.IsNutritionAutoCalculated || servings != 1 || selection.Count == 0)) {
            return Result.Failure<Meal>(Errors.Validation.Invalid("Items", "Only calculated meals can use individual portions."));
        }
        if (selection is not null && !ContainsAllItems(source, selection)) {
            return Result.Failure<Meal>(Errors.Validation.Invalid("Items", "Only recorded foods from this meal can be repeated."));
        }
        if (selection is null && source.Items.Any(item => item.Amount * servings is not (> 0 and <= 1_000_000))) {
            return Result.Failure<Meal>(Errors.Validation.Invalid("Servings", "Invalid scaled item amount."));
        }

        if (source.Items.Count == 0 && source.AiSessions.Count > 0 &&
            !source.AiSessions.Any(session => session.Items.Any(item => MealContents.CountsAsFood(item.Resolution)))) {
            return Result.Failure<Meal>(Errors.Validation.Required("Items"));
        }

        var meal = Meal.Create(source.UserId, targetDate, mealType);
        CopyItems(source, meal, servings, selection);
        if (!TryCopyAiSessions(source, meal, servings, selection)) {
            return Result.Failure<Meal>(Errors.Validation.Invalid("Servings", "Invalid scaled AI item."));
        }

        // Capture the selected quantities before restoring missing snapshots. Older targets
        // may have no serving revision, while newer copies have the restored revision.
        MealComposition? legacy = existing.Count > 0 && meal.Items.Any(i => !i.HasNutritionSnapshot)
            ? new MealComposition(meal) : null;
        Meal? legacySource = meal.Items.Any(i => i.IsRecipe && !i.HasNutritionSnapshot) ? source : null;
        Result result = await MealNutritionApplier.ApplyAsync(
            meal, source.UserId, nutrition, ScaleNutrition(source, servings), legacySource, cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<Meal>(result.Error);
        }
        if (existing.Count > 0 && (existing.Any(new MealComposition(meal).Matches) ||
                (legacy is not null && existing.Any(legacy.Matches)))) {
            return Result.Failure<Meal>(MealErrors.Duplicate());
        }
        return Result.Success(meal);
    }

    public static async Task<Result<RepeatedMealDayModel>> StoreWithUndoAsync(
        UserId owner, IReadOnlyList<Meal> copies, IMealWriteRepository writes, IMealAchievementEvaluationRequest achievements,
        IMealDayUndoProtector undo, TimeProvider clock, CancellationToken cancellationToken) {
        foreach (Meal meal in copies) {
            await writes.AddAsync(meal, cancellationToken);
        }
        await achievements.EnqueueAsync(owner, cancellationToken);
        DateTime expires = clock.GetUtcNow().UtcDateTime.AddSeconds(30);
        var receipt = new MealDayUndoReceipt(expires,
            [.. copies.Select(meal => new MealDayUndoEntry(meal.Id, meal.GetEditRevision()))]);
        return Result.Success(new RepeatedMealDayModel(undo.Protect(owner, receipt), expires, copies.Count));
    }

    private static bool ContainsAllItems(Meal source, IReadOnlyDictionary<Guid, double> selection) {
        // A wire id identifies exactly one edible row, even across the two item tables.
        HashSet<Guid> missing = [.. selection.Keys];
        IEnumerable<Guid> ids = source.Items.Select(item => item.Id.Value)
            .Concat(source.AiSessions.SelectMany(session => session.Items)
                .Where(item => MealContents.CountsAsFood(item.Resolution))
                .Select(item => item.Id.Value));
        foreach (Guid id in ids) {
            if (selection.ContainsKey(id) && !missing.Remove(id)) {
                return false;
            }
        }
        return missing.Count == 0;
    }

    private static void CopyItems(Meal sourceMeal, Meal newMeal, double servings, IReadOnlyDictionary<Guid, double>? selection) {
        foreach (MealItem item in sourceMeal.Items) {
            double amount = item.Amount * servings;
            if (selection is not null && !selection.TryGetValue(item.Id.Value, out amount)) {
                continue;
            }
            MealItem? copiedItem = null;
            if (item.ProductId.HasValue) {
                copiedItem = newMeal.AddProduct(item.ProductId.Value, ProductUnitQuantity.FromUnits(amount));
            } else if (item.RecipeId.HasValue) {
                copiedItem = newMeal.AddRecipe(item.RecipeId.Value, RecipeServingQuantity.FromServings(amount));
            }

            copiedItem?.CopySourceAndSnapshotFrom(item);
            copiedItem?.ApplySource(sourceAiItemId: null, item.Origin);
        }
    }

    private static bool TryCopyAiSessions(Meal sourceMeal, Meal newMeal, double servings, IReadOnlyDictionary<Guid, double>? selection) {
        foreach (MealAiSession session in sourceMeal.AiSessions) {
            List<MealAiItemData> items = [];
            foreach (MealAiItem item in session.Items.Where(item => MealContents.CountsAsFood(item.Resolution))) {
                double amount = item.Amount * servings;
                if (selection is not null && !selection.TryGetValue(item.Id.Value, out amount)) {
                    continue;
                }
                double factor = selection is null ? servings : amount / item.Amount;
                if (!MealAiItemData.TryCreate(
                    item.NameEn, item.NameLocal, amount, item.Unit,
                    item.Calories * factor, item.Proteins * factor, item.Fats * factor,
                    item.Carbs * factor, item.Fiber * factor, item.Alcohol * factor,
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
