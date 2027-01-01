using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

/// <summary>Associates each provider estimate with exactly one of the requested portions.</summary>
public static class FoodNutritionAlignment {
    public static Result<FoodNutritionModel> Align(IReadOnlyList<FoodVisionItemModel> portions, FoodNutritionModel nutrition) {
        if (portions.Count == 0 || !FoodRecognitionPolicy.IsValidNutrition(nutrition, portions.Count)) {
            return Mismatch();
        }

        // Match exact portions first. This also handles multiple portions of the same food in reverse order.
        var indices = new Dictionary<(string Name, string Unit, decimal Amount), Queue<int>>();
        for (int i = 0; i < portions.Count; i++) {
            FoodVisionItemModel item = portions[i];
            (string Name, string Unit, decimal Amount) key = (item.NameEn.ToUpperInvariant(), item.Unit, item.Amount);
            if (!indices.TryGetValue(key, out Queue<int>? positions)) {
                positions = new Queue<int>();
                indices.Add(key, positions);
            }
            positions.Enqueue(i);
        }

        var remaining = new Dictionary<(string Name, string Unit), FoodNutritionItemModel>();
        var rows = new FoodNutritionItemModel[portions.Count];
        foreach (FoodNutritionItemModel item in nutrition.Items) {
            if (FoodRecognitionPolicy.NormalizePortion(item.Amount, item.Unit) is not { } portion) {
                return Mismatch();
            }
            string name = item.Name.Trim().ToUpperInvariant();
            FoodNutritionItemModel normalized = item with { Amount = portion.Amount, Unit = portion.Unit };
            if (indices.TryGetValue((name, portion.Unit, portion.Amount), out Queue<int>? positions) && positions.TryDequeue(out int index)) {
                rows[index] = normalized with { Name = portions[index].NameEn };
            } else if (!remaining.TryAdd((name, portion.Unit), normalized)) {
                // More than one unmatched estimate would make rescaling ambiguous.
                return Mismatch();
            }
        }

        try {
            for (int i = 0; i < portions.Count; i++) {
                if (rows[i] is not null) {
                    continue;
                }
                FoodVisionItemModel target = portions[i];
                if (!remaining.Remove((target.NameEn.ToUpperInvariant(), target.Unit), out FoodNutritionItemModel? estimate)) {
                    return Mismatch();
                }
                rows[i] = Scale(estimate, target);
            }
            var aligned = new FoodNutritionModel(rows.Sum(x => x.Calories), rows.Sum(x => x.Protein),
                rows.Sum(x => x.Fat), rows.Sum(x => x.Carbs), rows.Sum(x => x.Fiber), rows.Sum(x => x.Alcohol),
                rows.SequenceEqual(nutrition.Items) ? nutrition.Items : rows, nutrition.Notes);
            return Result.Success(aligned == nutrition ? nutrition : aligned);
        } catch (OverflowException) {
            return Mismatch();
        }
    }

    private static FoodNutritionItemModel Scale(FoodNutritionItemModel estimate, FoodVisionItemModel target) {
        decimal ForPortion(decimal value) => value * target.Amount / estimate.Amount;
        return new FoodNutritionItemModel(target.NameEn, target.Amount, target.Unit, ForPortion(estimate.Calories),
            ForPortion(estimate.Protein), ForPortion(estimate.Fat), ForPortion(estimate.Carbs),
            ForPortion(estimate.Fiber), ForPortion(estimate.Alcohol));
    }

    private static Result<FoodNutritionModel> Mismatch() =>
        Result.Failure<FoodNutritionModel>(AiErrors.InvalidResponse("Nutrition does not match the requested food portions."));
}
