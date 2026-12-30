using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Mappings;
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
        var newMeal = Meal.Create(values.UserId, command.TargetDate, values.MealType);
        CopyItems(values.SourceMeal, newMeal, command.Servings);
        if (!TryCopyAiSessions(values.SourceMeal, newMeal, command.Servings)) {
            return Result.Failure<MealModel>(Errors.Validation.Invalid(nameof(command.Servings), "Invalid scaled AI item."));
        }

        Result nutritionResult = await MealNutritionApplier.ApplyAsync(
            newMeal, values.UserId, mealNutritionService, ScaleNutrition(values.SourceMeal, command.Servings), cancellationToken);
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

        if (command.Servings is not (>= 0.25 and <= 5) || command.Servings % 0.25 != 0) {
            return Result.Failure<RepeatMealValues>(Errors.Validation.Invalid(
                nameof(command.Servings), "Servings must be between 0.25 and 5 in increments of 0.25."));
        }

        UserId userId = userIdResult.Value;
        MealId sourceMealId = sourceMealIdResult.Value;
        Meal? sourceMeal = await mealReadRepository.GetRepeatSourceAsync(sourceMealId, userId, cancellationToken);
        if (sourceMeal is null) {
            return Result.Failure<RepeatMealValues>(MealErrors.NotFound(command.MealId));
        }

        if (command.ExpectedRevision is { } expected && !string.Equals(expected, sourceMeal.GetEditRevision(), StringComparison.Ordinal)) {
            return Result.Failure<RepeatMealValues>(MealErrors.Changed());
        }

        if (sourceMeal.Items.Any(item => item.Amount * command.Servings is not (> 0 and <= 1_000_000))) {
            return Result.Failure<RepeatMealValues>(Errors.Validation.Invalid(nameof(command.Servings), "Invalid scaled item amount."));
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
