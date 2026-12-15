using System.ComponentModel;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Application.Commands.CorrectMeal;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.Meals.Presentation.Plugin;

[McpServerToolType]
public sealed class MealDiaryPluginTools(ISender sender, IHttpContextAccessor http) {
    [McpServerTool(Name = RecipePluginAccess.LogMealTool, Title = "Log a meal in FoodDiary", ReadOnly = false,
        Destructive = false, OpenWorld = false, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.LogMealsScope + "\"]}]")]
    [Description("Log one meal after the user explicitly asks. Use saved products or recipes for known items and clearly confirmed estimates for the rest.")]
    public async Task<CallToolResult> LogMealAsync(
        [Description("A UUID for this meal. Reuse it with identical input on retry.")] Guid operationId,
        [Description("ISO 8601 time of the meal including Z or a numeric UTC offset.")] string timestamp,
        [Description("Breakfast, Lunch, Dinner, Snack, or Other.")] string mealType,
        CancellationToken cancellationToken,
        IReadOnlyList<SavedMealItem>? savedItems = null, IReadOnlyList<EstimatedMealItem>? estimatedItems = null) {
        if (operationId == Guid.Empty || !RecipePluginAccess.TryParseDiaryTimestamp(timestamp, out DateTime utc) ||
            (savedItems?.Count ?? 0) + (estimatedItems?.Count ?? 0) is < 1 or > 30 ||
            savedItems?.Any(static item => item is null || (item.ProductId.HasValue == item.RecipeId.HasValue) ||
                item.ProductId == Guid.Empty || item.RecipeId == Guid.Empty) == true ||
            estimatedItems?.Any(static item => item?.HasCompleteNutrition() != true) == true) {
            return Error("Provide a meal operation ID, a timestamp with a UTC offset, and up to 30 valid items with complete quantities.");
        }

        HttpContext context = http.HttpContext!;
        if (estimatedItems is { Count: > 0 } && context.Features.Get<RecipePluginDiaryConsent>()?.AllowsEstimates != true) {
            return Error("Review AI processing choices in FoodDiary privacy settings before logging an estimated meal.");
        }

        Guid owner = RecipePluginAccess.GetOwner(context.User);
        MealItemInput[] items = savedItems?.Select(static item => new MealItemInput(item.ProductId, item.RecipeId, item.Amount) {
            ExpectedRecipeRevision = item.ExpectedRecipeRevision,
            ExpectedProductRevision = item.ExpectedProductRevision,
            ExpectedProductUnit = item.ExpectedProductUnit,
        })
            .ToArray() ?? [];
        MealAiSessionInput[] sessions = estimatedItems is { Count: > 0 }
            ? [new MealAiSessionInput(ImageAssetId: null, Source: "Text", RecognizedAtUtc: null, Notes: null,
                estimatedItems.Select(static item => new MealAiItemInput(item.Name, NameLocal: null, item.Amount, item.Unit,
                    item.CaloriesKcal!.Value, item.ProteinG!.Value, item.FatG!.Value, item.CarbsG!.Value, item.FiberG!.Value,
                    item.AlcoholG!.Value, Resolution: "Accepted")).ToArray())]
            : [];
        var command = new CreateMealCommand(owner, utc, mealType, Comment: null, ImageUrl: null, ImageAssetId: null,
            items, sessions, IsNutritionAutoCalculated: true, ManualCalories: null, ManualProteins: null, ManualFats: null,
            ManualCarbs: null, ManualFiber: null, ManualAlcohol: null, PreMealSatietyLevel: 0, PostMealSatietyLevel: 0);
        string hash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(command, JsonSerializerOptions.Web)));
        string key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{owner:N}:{RecipePluginAccess.LogMealTool}:{operationId:N}")));
        Result<MealModel> result = await sender.Send(
            command with { Operation = new AtomicOperation(owner, key, hash, TimeSpan.FromDays(1)) },
            cancellationToken);
        if (result.IsFailure) {
            return Error("FoodDiary could not log this meal. Verify the quantities, the saved items, and the original details if retrying.");
        }

        MealModel meal = result.Value;
        JsonElement payload = JsonSerializer.SerializeToElement(new {
            meal.Id,
            meal.Date,
            meal.MealType,
            containsEstimates = sessions.Length != 0,
            caloriesKcal = meal.TotalCalories,
            proteinG = meal.TotalProteins,
            fatG = meal.TotalFats,
            carbsG = meal.TotalCarbs,
            fiberG = meal.TotalFiber,
            alcoholG = meal.TotalAlcohol,
        }, JsonSerializerOptions.Web);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    [McpServerTool(Name = RecipePluginAccess.CorrectMealTool, Title = "Correct a FoodDiary meal", ReadOnly = false,
        Destructive = true, OpenWorld = false, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.UpdateMealsScope + "\"]}]")]
    [Description("Correct an existing meal's time, meal type, or one item's portion after the user asks. Read the diary entry first.")]
    public async Task<CallToolResult> CorrectMealAsync(
        Guid mealId,
        [Description("The current timestamp returned by list_diary_entries, including its UTC offset.")] string expectedTimestamp,
        CancellationToken cancellationToken,
        [Description("The current meal type returned by list_diary_entries.")] string? expectedMealType = null,
        [Description("New ISO 8601 timestamp with a UTC offset.")] string? timestamp = null,
        [Description("New meal type: Breakfast, Lunch, Dinner, Snack, or Other.")] string? mealType = null,
        MealPortionPatch? portion = null) {
        if (mealId == Guid.Empty || !RecipePluginAccess.TryParseDiaryTimestamp(expectedTimestamp, out DateTime expected) ||
            !TryOptionalTimestamp(timestamp, out DateTime? date) || !TryOptionalMealType(expectedMealType, out MealType? expectedType) ||
            !TryOptionalMealType(mealType, out MealType? type) || (date is null && type is null && portion is null)) {
            return Error("Read the current meal before correcting its time, type, or portion.");
        }

        HttpContext context = http.HttpContext!;
        if (portion?.IsEstimate == true && context.Features.Get<RecipePluginDiaryConsent>()?.AllowsEstimates != true) {
            return Error("Review AI processing choices in FoodDiary privacy settings before correcting an estimated portion.");
        }

        Guid owner = RecipePluginAccess.GetOwner(context.User);
        MealAmountCorrection? amountCorrection = portion is null ? null :
            new MealAmountCorrection(portion.ItemId, portion.IsEstimate, portion.ExpectedAmount, portion.Amount);
        Result<MealModel> result = await sender.Send(
            new CorrectMealCommand(owner, mealId, expected, expectedType, date, type, amountCorrection), cancellationToken);
        if (result.IsFailure) {
            return result.Error.Kind is ErrorKind.Conflict or ErrorKind.NotFound
                ? Error("FoodDiary could not match the recorded meal or portion. Read the diary again before retrying.")
                : Error("FoodDiary could not correct this meal. Check the requested portion, meal type, and time.");
        }

        MealModel meal = result.Value;
        JsonElement payload = JsonSerializer.SerializeToElement(new {
            meal.Id,
            timestampUtc = meal.Date,
            meal.MealType,
            caloriesKcal = meal.TotalCalories,
            meal.IsNutritionAutoCalculated,
        }, JsonSerializerOptions.Web);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static bool TryOptionalMealType(string? value, out MealType? type) {
        type = null;
        if (value is null) {
            return true;
        }
        if (!Enum.TryParse(value, ignoreCase: true, out MealType parsed) || !Enum.IsDefined(parsed)) {
            return false;
        }
        type = parsed;
        return true;
    }

    private static bool TryOptionalTimestamp(string? value, out DateTime? timestamp) {
        timestamp = null;
        if (value is null) {
            return true;
        }
        if (!RecipePluginAccess.TryParseDiaryTimestamp(value, out DateTime utc)) {
            return false;
        }
        timestamp = utc;
        return true;
    }

    public sealed record MealPortionPatch(
        Guid ItemId,
        [property: Description("True for an item listed with kind estimate, false for a saved item.")] bool IsEstimate,
        [property: Description("Current amount from list_diary_entries.")] double ExpectedAmount,
        [property: Description("New amount in the same unit. Nutrition estimates are scaled to the new amount.")] double Amount);

    private static CallToolResult Error(string message) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = message }],
    };

    public sealed record SavedMealItem(
        [property: Description("Quantity in the saved product's own unit or in recipe servings.")] double Amount,
        Guid? ProductId = null, Guid? RecipeId = null,
        [property: Description("Pass the selected product's measurementRevision.")] int ExpectedProductRevision = 0,
        [property: Description("Pass the selected product's unit.")] string? ExpectedProductUnit = null,
        [property: Description("For a recipe use the servingRevision returned with the chosen recipe.")] string? ExpectedRecipeRevision = null);

    [Description("Approximate nutrition totals for the consumed amount of this item. All six nutrition values are required.")]
    public sealed record EstimatedMealItem(string Name, double Amount, string Unit, double? CaloriesKcal,
        double? ProteinG, double? FatG, double? CarbsG, double? FiberG, double? AlcoholG) {
        internal bool HasCompleteNutrition() =>
            Amount is > 0 and <= 1_000_000 && CaloriesKcal is >= 0 and <= 100_000 &&
            ProteinG is >= 0 and <= 10_000 && FatG is >= 0 and <= 10_000 &&
            CarbsG is >= 0 and <= 10_000 && FiberG is >= 0 and <= 10_000 && AlcoholG is >= 0 and <= 10_000;
    }
}
