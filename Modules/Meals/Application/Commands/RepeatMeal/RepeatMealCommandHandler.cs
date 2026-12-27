using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Mappings;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Common.Validation;

using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Common;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;

public sealed class RepeatMealCommandHandler(
    IMealReadRepository mealReadRepository,
    IMealWriteRepository mealWriteRepository,
    IMealNutritionService mealNutritionService,
    ICurrentUserAccessService currentUserAccessService,
    IMealAchievementEvaluationRequest achievementEvaluationOutbox)
    : ICommandHandler<RepeatMealCommand, Result<MealModel>> {
    public RepeatMealCommandHandler(
        IMealReadRepository mealReadRepository,
        IMealWriteRepository mealWriteRepository,
        IMealNutritionService mealNutritionService,
        ICurrentUserAccessService currentUserAccessService)
        : this(mealReadRepository, mealWriteRepository, mealNutritionService, currentUserAccessService,
            NullAchievementEvaluationOutbox.Instance) {
    }

    private sealed record RepeatMealValues(
        UserId UserId,
        Meal SourceMeal,
        MealType? MealType);

    public async Task<Result<MealModel>> Handle(
        RepeatMealCommand command,
        CancellationToken cancellationToken) {
        Result<RepeatMealValues> valuesResult = await PrepareRepeatValuesAsync(command, cancellationToken);
        if (valuesResult.IsFailure) {
            return Result.Failure<MealModel>(valuesResult.Error);
        }

        RepeatMealValues values = valuesResult.Value;
        Meal newMeal = CreateRepeatedMeal(command, values);
        CopyItems(values.SourceMeal, newMeal);
        CopyAiSessions(values.SourceMeal, newMeal, command.TargetDate);
        Result nutritionResult = await ApplyNutritionAsync(values.SourceMeal, newMeal, values.UserId, cancellationToken);
        if (nutritionResult.IsFailure) {
            return Result.Failure<MealModel>(nutritionResult.Error);
        }

        await mealWriteRepository.AddAsync(newMeal, cancellationToken);
        await achievementEvaluationOutbox.EnqueueAsync(values.UserId, cancellationToken);
        MealProjectionReadModel projection = await mealWriteRepository.ProjectStagedAsync(newMeal, cancellationToken);
        return Result.Success(projection.ToModel());
    }

    private async Task<Result<RepeatMealValues>> PrepareRepeatValuesAsync(
        RepeatMealCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<RepeatMealValues>(userIdResult);
        }

        Result<MealId> sourceMealIdResult = RequiredIdParser.Parse(
            command.MealId,
            nameof(command.MealId),
            "Meal id must not be empty.",
            value => new MealId(value));
        if (sourceMealIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<RepeatMealValues, MealId>(sourceMealIdResult);
        }

        UserId userId = userIdResult.Value;
        MealId sourceMealId = sourceMealIdResult.Value;
        Meal? sourceMeal = await mealReadRepository.GetRepeatSourceAsync(sourceMealId, userId, cancellationToken);
        if (sourceMeal is null) {
            return Result.Failure<RepeatMealValues>(MealErrors.NotFound(command.MealId));
        }

        if (sourceMeal.Items.Count == 0 && sourceMeal.AiSessions.Count > 0 &&
            !sourceMeal.AiSessions.Any(session => session.Items.Any(item => MealContents.CountsAsFood(item.Resolution)))) {
            return Result.Failure<RepeatMealValues>(Errors.Validation.Required("Items"));
        }

        Result<MealType?> mealTypeResult = EnumValueParser.ParseOptional<MealType>(
            command.MealType ?? sourceMeal.MealType?.ToString(),
            "MealType",
            "Unknown meal type value.");
        return mealTypeResult.IsFailure
            ? Result.Failure<RepeatMealValues>(mealTypeResult.Error)
            : Result.Success(new RepeatMealValues(userId, sourceMeal, mealTypeResult.Value));
    }

    private static Meal CreateRepeatedMeal(RepeatMealCommand command, RepeatMealValues values) {
        Meal sourceMeal = values.SourceMeal;
        bool shouldCopyMealImage = !sourceMeal.AiSessions.Any(session => session.ImageAssetId.HasValue);
        return Meal.Create(
            values.UserId,
            command.TargetDate,
            values.MealType,
            sourceMeal.Comment,
            shouldCopyMealImage ? sourceMeal.ImageUrl : null,
            shouldCopyMealImage ? sourceMeal.ImageAssetId : null,
            sourceMeal.PreMealSatietyLevel,
            sourceMeal.PostMealSatietyLevel);
    }

    private static void CopyItems(Meal sourceMeal, Meal newMeal) {
        foreach (MealItem item in sourceMeal.Items) {
            MealItem? copiedItem = null;
            if (item.ProductId.HasValue) {
                copiedItem = newMeal.AddProduct(item.ProductId.Value, ProductUnitQuantity.FromUnits(item.Amount));
            } else if (item.RecipeId.HasValue) {
                copiedItem = newMeal.AddRecipe(item.RecipeId.Value, RecipeServingQuantity.FromServings(item.Amount));
            }

            copiedItem?.CopySourceAndSnapshotFrom(item);
        }
    }

    private static void CopyAiSessions(Meal sourceMeal, Meal newMeal, DateTime targetDate) {
        DateTime targetRecognizedAtUtc = targetDate.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(targetDate, DateTimeKind.Utc)
            : targetDate.ToUniversalTime();

        foreach (MealAiSession session in sourceMeal.AiSessions) {
            var items = session.Items
                .Select(item => MealAiItemData.Create(
                    item.NameEn,
                    item.NameLocal,
                    item.Amount,
                    item.Unit,
                    item.Calories,
                    item.Proteins,
                    item.Fats,
                    item.Carbs,
                    item.Fiber,
                    item.Alcohol,
                    item.Confidence,
                    item.Resolution))
                .ToList();

            newMeal.AddAiSession(session.ImageAssetId, session.Source, targetRecognizedAtUtc, session.Notes, items);
        }
    }

    private async Task<Result> ApplyNutritionAsync(
        Meal sourceMeal,
        Meal newMeal,
        UserId userId,
        CancellationToken cancellationToken) {
        Result<MealNutritionSummary> nutritionResult = await mealNutritionService.CalculateAsync(newMeal, userId, cancellationToken);
        if (nutritionResult.IsFailure) {
            return Result.Failure(nutritionResult.Error);
        }
        if (sourceMeal.IsNutritionAutoCalculated) {
            if (nutritionResult.IsSuccess) {
                newMeal.ApplyNutrition(new MealNutritionUpdate(
                    nutritionResult.Value.Calories,
                    nutritionResult.Value.Proteins,
                    nutritionResult.Value.Fats,
                    nutritionResult.Value.Carbs,
                    nutritionResult.Value.Fiber,
                    nutritionResult.Value.Alcohol,
                    IsAutoCalculated: true));
            }

            return nutritionResult.IsFailure ? Result.Failure(nutritionResult.Error) : Result.Success();
        }

        newMeal.ApplyNutrition(new MealNutritionUpdate(
            TotalCalories: sourceMeal.TotalCalories,
            TotalProteins: sourceMeal.TotalProteins,
            TotalFats: sourceMeal.TotalFats,
            TotalCarbs: sourceMeal.TotalCarbs,
            TotalFiber: sourceMeal.TotalFiber,
            TotalAlcohol: sourceMeal.TotalAlcohol,
            IsAutoCalculated: false,
            ManualCalories: sourceMeal.ManualCalories,
            ManualProteins: sourceMeal.ManualProteins,
            ManualFats: sourceMeal.ManualFats,
            ManualCarbs: sourceMeal.ManualCarbs,
            ManualFiber: sourceMeal.ManualFiber,
            ManualAlcohol: sourceMeal.ManualAlcohol));
        return Result.Success();
    }
}
