using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Domain.Recognition;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

public static class FoodRecognitionPolicy {
    public static bool RequiresNutrition(bool isProductLabel, FoodVisionModel vision) => !isProductLabel && vision.Items.Count > 0;

    // Jobs saved by earlier versions sorted nutrition by calories independently of the image positions.
    public static FoodRecognitionJobModel ForRead(FoodRecognitionJobModel job) {
        if (job.IsProductLabel || FoodRecognitionLifecycle.Decode(job.Status) != FoodRecognitionStatus.Succeeded ||
            job.Vision is null || job.ErrorCode is not null) {
            return job;
        }
        FoodVisionModel? vision = NormalizeVision(job.Vision);
        if (vision is null || vision.Items.Count == 0) {
            return job with { Vision = vision, Nutrition = null };
        }
        if (job.Nutrition is null || job.NutritionErrorCode is not null) {
            return job with {
                Vision = vision,
                Nutrition = null,
                NutritionErrorCode = job.NutritionErrorCode ?? AiErrors.InvalidResponse("Missing nutrition.").Code,
            };
        }
        Result<FoodNutritionModel> nutrition = FoodNutritionAlignment.Align(vision.Items, job.Nutrition);
        if (nutrition.IsFailure) {
            return job with { Vision = vision, Nutrition = null, NutritionErrorCode = nutrition.Error.Code };
        }
        return vision == job.Vision && nutrition.Value == job.Nutrition
            ? job
            : job with { Vision = vision, Nutrition = nutrition.Value };
    }

    public static FoodVisionModel? NormalizeVision(FoodVisionModel vision) {
        if (vision.Items is null) {
            return null;
        }
        FoodVisionItemModel[]? normalized = null;
        for (int i = 0; i < vision.Items.Count; i++) {
            FoodVisionItemModel item = vision.Items[i];
            if (item is null || string.IsNullOrWhiteSpace(item.NameEn) || item.NameEn.Trim().Length > 256 ||
                !IsProbability(item.Confidence) || !IsOptionalProbability(item.CenterX) || !IsOptionalProbability(item.CenterY) ||
                !IsOptionalProbability(item.LocationConfidence) || NormalizePortion(item.Amount, item.Unit) is not { } portion) {
                return null;
            }
            FoodVisionItemModel row = item with {
                NameEn = item.NameEn.Trim(),
                NameLocal = item.NameLocal?.Trim() is { Length: > 0 and <= 256 } local ? local : null,
                Amount = portion.Amount,
                Unit = portion.Unit,
            };
            if (row != item) {
                normalized ??= [.. vision.Items];
                normalized[i] = row;
            }
        }
        return normalized is null ? vision : vision with { Items = normalized };
    }

    public static (decimal Amount, string Unit)? NormalizePortion(decimal amount, string unit) {
        if (amount <= 0 || string.IsNullOrWhiteSpace(unit) || unit.Length > 32) {
            return null;
        }
        string value = unit.Trim().ToLowerInvariant();
        (string canonical, decimal multiplier) = value.TrimEnd('.') switch {
            "g" or "gr" or "gram" or "grams" or "г" or "гр" or "грамм" or "грамма" or "граммов" => ("g", 1m),
            "kg" or "kilogram" or "kilograms" or "кг" or "килограмм" or "килограмма" or "килограммов" => ("g", 1000m),
            "ml" or "milliliter" or "milliliters" or "millilitre" or "millilitres" or "мл" or "миллилитр" or "миллилитра" or "миллилитров" => ("ml", 1m),
            "l" or "liter" or "liters" or "litre" or "litres" or "л" or "литр" or "литра" or "литров" => ("ml", 1000m),
            "pc" or "pcs" or "piece" or "pieces" or "шт" or "штука" or "штуки" or "штук" => ("pcs", 1m),
            _ => (value, 1m),
        };
        return amount <= decimal.MaxValue / multiplier ? (amount * multiplier, canonical) : null;
    }

    public static bool IsValidNutrition(FoodNutritionModel nutrition, int expectedItems) =>
        AreNonnegative(nutrition.Calories, nutrition.Protein, nutrition.Fat, nutrition.Carbs, nutrition.Fiber, nutrition.Alcohol) &&
        nutrition.Items is { } items && items.Count == expectedItems && items.All(IsValidNutritionItem);

    public static bool IsValidNutritionItem(FoodNutritionItemModel item) => item is not null &&
        !string.IsNullOrWhiteSpace(item.Name) && !string.IsNullOrWhiteSpace(item.Unit) && item.Amount > 0 &&
        AreNonnegative(item.Calories, item.Protein, item.Fat, item.Carbs, item.Fiber, item.Alcohol);

    private static bool IsProbability(decimal value) => value is >= 0 and <= 1;
    private static bool IsOptionalProbability(decimal? value) => value is null || IsProbability(value.Value);
    private static bool AreNonnegative(params decimal[] values) => values.All(value => value >= 0);
}
