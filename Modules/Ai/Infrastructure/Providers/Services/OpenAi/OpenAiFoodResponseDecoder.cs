using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Integrations.Http.Http;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

/// <summary>Translates untrusted provider output into the owning application contract.</summary>
internal static class OpenAiFoodResponseDecoder {
    private static readonly JsonSerializerOptions Options = new() {
        PropertyNameCaseInsensitive = true,
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        MaxDepth = BoundedHttpContentReader.DefaultJsonMaxDepth,
    };

    public static Result<FoodVisionModel> Vision(string? text) {
        if (string.IsNullOrWhiteSpace(text)) {
            return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Missing output text."));
        }
        try {
            VisionOutput? parsed = JsonSerializer.Deserialize<VisionOutput>(text, Options);
            if (parsed is null) {
                return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Vision response is empty."));
            }
            FoodVisionModel? vision = FoodRecognitionPolicy.NormalizeVision(new FoodVisionModel(parsed.Items, parsed.Notes));
            if (vision is null) {
                return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Vision items are invalid."));
            }
            return Result.Success(vision with { Clarifications = ReadClarifications(parsed.Clarifications, vision.Items) });
        } catch (JsonException) {
            return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Vision JSON invalid."));
        }
    }

    // An optional suggestion must never invalidate an otherwise usable (and paid) recognition.
    private static IReadOnlyList<FoodClarificationModel>? ReadClarifications(
        JsonElement data, IReadOnlyList<FoodVisionItemModel> items) {
        if (items.Count == 0 || data.ValueKind != JsonValueKind.Array) {
            return null;
        }
        var questions = new List<FoodClarificationModel>();
        foreach (JsonElement entry in data.EnumerateArray().Take(2)) {
            if (ReadOptional<QuestionOutput>(entry) is not { } question ||
                question.ItemIndex < 0 || question.ItemIndex >= items.Count ||
                question.Question.Trim() is not { Length: > 0 and <= 160 } text ||
                question.Options.ValueKind != JsonValueKind.Array ||
                questions.Any(existing => existing.ItemIndex == question.ItemIndex)) {
                continue;
            }
            var options = new List<FoodClarificationOptionModel>();
            foreach (JsonElement value in question.Options.EnumerateArray().Take(3)) {
                if (ReadOptional<OptionOutput>(value) is not { } option || option.Action is not ("replace" or "add") ||
                    option.Label.Trim() is not { Length: > 0 and <= 80 } label ||
                    option.NameEn.Trim() is not { Length: > 0 and <= 256 } name ||
                    option.NameLocal.Trim() is not { Length: > 0 and <= 256 } local ||
                    FoodRecognitionPolicy.NormalizePortion(option.Amount, option.Unit) is not { Unit: "g" or "ml" or "pcs" } portion) {
                    continue;
                }
                var nutrition = new FoodNutritionItemModel(name, portion.Amount, portion.Unit, option.Calories,
                    option.Protein, option.Fat, option.Carbs, option.Fiber, option.Alcohol);
                if (!FoodRecognitionPolicy.IsValidNutritionItem(nutrition) ||
                    items.Any(item => string.Equals(item.NameEn, name, StringComparison.OrdinalIgnoreCase) &&
                        item.Amount == portion.Amount && string.Equals(item.Unit, portion.Unit, StringComparison.Ordinal)) ||
                    options.Any(existing => string.Equals(existing.Label, label, StringComparison.OrdinalIgnoreCase) ||
                        (string.Equals(existing.NameEn, name, StringComparison.OrdinalIgnoreCase) &&
                         existing.Amount == portion.Amount && string.Equals(existing.Unit, portion.Unit, StringComparison.Ordinal)))) {
                    continue;
                }
                options.Add(new FoodClarificationOptionModel(option.Action, label, name, local, portion.Amount, portion.Unit, nutrition));
            }
            if (options.Count > 0) {
                questions.Add(new FoodClarificationModel(question.ItemIndex, text, options));
            }
        }
        return questions.Count == 0 ? null : questions;
    }

    private static T? ReadOptional<T>(JsonElement value) where T : class {
        try {
            return value.Deserialize<T>(Options);
        } catch (JsonException) {
            return null;
        }
    }

    private sealed record VisionOutput(IReadOnlyList<FoodVisionItemModel> Items, string? Notes = null, JsonElement Clarifications = default);
    private sealed record QuestionOutput(int ItemIndex, string Question, JsonElement Options);
    private sealed record OptionOutput(string Action, string Label, string NameEn, string NameLocal, decimal Amount, string Unit,
        decimal Calories, decimal Protein, decimal Fat, decimal Carbs, decimal Fiber, decimal Alcohol);

    public static Result<FoodNutritionModel> Nutrition(string? text, int expectedItems) {
        if (string.IsNullOrWhiteSpace(text)) {
            return Result.Failure<FoodNutritionModel>(AiErrors.InvalidResponse("Missing output text."));
        }
        try {
            FoodNutritionModel? parsed = JsonSerializer.Deserialize<FoodNutritionModel>(text, Options);
            if (parsed is null) {
                return Result.Failure<FoodNutritionModel>(AiErrors.InvalidResponse("Nutrition response is empty."));
            }
            return FoodRecognitionPolicy.IsValidNutrition(parsed, expectedItems)
                ? Result.Success(parsed)
                : Result.Failure<FoodNutritionModel>(AiErrors.InvalidResponse("Nutrition items are invalid."));
        } catch (JsonException) {
            return Result.Failure<FoodNutritionModel>(AiErrors.InvalidResponse("Nutrition JSON invalid."));
        }
    }

    public static Result<FoodVisionModel> ProductLabel(string? text) {
        if (string.IsNullOrWhiteSpace(text)) {
            return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Missing product label output."));
        }
        try {
            ProductLabelModel? label = JsonSerializer.Deserialize<ProductLabelModel>(text, Options);
            if (label is null || label.BaseAmount is <= 0 || label.BaseUnit is not (null or "g" or "ml" or "pcs") ||
                new[] { label.Calories, label.Protein, label.Fat, label.Carbs, label.Fiber, label.Alcohol }.Any(value => value is < 0)) {
                return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Invalid product label values."));
            }
            return Result.Success(new FoodVisionModel([], ProductLabel: label));
        } catch (JsonException) {
            return Result.Failure<FoodVisionModel>(AiErrors.InvalidResponse("Invalid product label JSON."));
        }
    }
}
