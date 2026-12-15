using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;

internal static class UpdateMealApplier {
    public static async Task<Result> ApplyAsync(
        Meal meal,
        UpdateMealCommand command,
        UpdateMealValues values,
        IMealNutritionService mealNutritionService,
        IImageAssetAccessService imageAssetAccessService,
        TimeProvider dateTimeProvider,
        CancellationToken cancellationToken) {
        if (command.PreserveContents &&
            ((command.IsNutritionAutoCalculatedSpecified && command.IsNutritionAutoCalculated != meal.IsNutritionAutoCalculated) ||
                command.ManualCalories.HasValue || command.ManualProteins.HasValue || command.ManualFats.HasValue ||
                command.ManualCarbs.HasValue || command.ManualFiber.HasValue || command.ManualAlcohol.HasValue)) {
            return Result.Failure(Errors.Validation.Invalid(nameof(command.Items), "Include meal contents to change nutrition."));
        }

        if (command.MealTypeSpecified) {
            meal.UpdateMealType(values.MealType);
        }
        if (command.CommentSpecified) {
            meal.UpdateComment(command.Comment);
        }
        if (command.ImageSpecified) {
            string? imageUrl = values.ImageAsset?.Url ?? command.ImageUrl;
            meal.UpdateImage(
                imageUrl,
                clearImageUrl: imageUrl is null,
                imageAssetId: values.ImageAssetId,
                clearImageAssetId: values.ImageAssetId is null);
        }

        int before = command.PreMealSatietyLevelSpecified ? command.PreMealSatietyLevel : meal.PreMealSatietyLevel;
        int after = command.PostMealSatietyLevelSpecified ? command.PostMealSatietyLevel : meal.PostMealSatietyLevel;
        Result satietyValidation = SatietyLevelValidator.Validate(before, after);

        if (satietyValidation.IsFailure) {
            return satietyValidation;
        }

        meal.UpdateSatietyLevels(before, after);
        if (command.PreserveContents) {
            return Result.Success();
        }

        meal.ClearAiSessions();

        Result itemsResult = MealManualItemAppender.Replace(meal, command.Items);
        if (itemsResult.IsFailure) {
            return itemsResult;
        }

        Result aiSessionsResult = await MealAiSessionAppender.AddAsync(
            meal,
            command.AiSessions,
            values.UserId,
            imageAssetAccessService,
            dateTimeProvider,
            cancellationToken);
        if (aiSessionsResult.IsFailure) {
            return aiSessionsResult;
        }

        return await MealNutritionApplier.ApplyAsync(
            meal,
            values.UserId,
            mealNutritionService,
            CreateNutritionInput(command),
            cancellationToken);
    }

    private static MealNutritionInput CreateNutritionInput(UpdateMealCommand command) =>
        new(
            command.IsNutritionAutoCalculated,
            command.ManualCalories,
            command.ManualProteins,
            command.ManualFats,
            command.ManualCarbs,
            command.ManualFiber,
            command.ManualAlcohol);
}
