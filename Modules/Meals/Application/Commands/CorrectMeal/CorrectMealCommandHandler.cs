using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.CorrectMeal;

public sealed class CorrectMealCommandHandler(
    IMealReadRepository reads,
    IMealWriteRepository writes,
    ICurrentUserAccessService access,
    IMealNutritionService nutrition,
    IMealAchievementEvaluationRequest achievementEvaluationOutbox,
    ISender sender) : ICommandHandler<CorrectMealCommand, Result<MealModel>> {
    public async Task<Result<MealModel>> Handle(CorrectMealCommand command, CancellationToken cancellationToken) {
        if (command.ExpectedDate.Kind != DateTimeKind.Utc ||
            command.Date is { Kind: not DateTimeKind.Utc } ||
            (command.Date is null && command.MealType is null && command.Portion is null)) {
            return Result.Failure<MealModel>(Errors.Validation.Invalid(nameof(command), "Specify the meal, its original time and the changes to apply."));
        }

        Result<MealId> mealId = RequiredIdParser.Parse(command.MealId, nameof(command.MealId), "Meal id must not be empty.",
            static value => new MealId(value));
        if (mealId.IsFailure) {
            return RequiredIdParser.ToFailure<MealModel, MealId>(mealId);
        }

        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<MealModel>(owner.Error);
        }

        Meal? meal = await reads.GetByIdAsync(mealId.Value, owner.Value, includeItems: true, asTracking: true, cancellationToken);
        if (meal is null) {
            return Result.Failure<MealModel>(MealErrors.NotFound(command.MealId));
        }
        if (meal.Date != command.ExpectedDate || meal.MealType != command.ExpectedMealType) {
            return Result.Failure<MealModel>(MealErrors.Changed());
        }

        if (command.Portion is { } portion) {
            Result correction = ApplyPortion(meal, portion);
            if (correction.IsFailure) {
                return Result.Failure<MealModel>(correction.Error);
            }

            if (meal.IsNutritionAutoCalculated) {
                Result totals = await MealNutritionApplier.ApplyAsync(meal, owner.Value, nutrition,
                    new MealNutritionInput(IsNutritionAutoCalculated: true, ManualCalories: null, ManualProteins: null,
                        ManualFats: null, ManualCarbs: null, ManualFiber: null, ManualAlcohol: null), cancellationToken);
                if (totals.IsFailure) {
                    return Result.Failure<MealModel>(totals.Error);
                }
            }
        }
        if (command.Date is { } date) {
            await MealDateChange.ApplyAsync(meal, date, achievementEvaluationOutbox, cancellationToken);
        }
        if (command.MealType is { } type) {
            meal.UpdateMealType(type);
        }

        await writes.UpdateAsync(meal, cancellationToken);
        MealProjectionReadModel projection = await writes.ProjectStagedAsync(meal, cancellationToken);
        return Result.Success(await MealReadSupport.ToModelWithFavoriteAsync(sender, owner.Value, projection, cancellationToken));
    }

    private static Result ApplyPortion(Meal meal, MealAmountCorrection correction) {
        if (correction.ItemId == Guid.Empty || correction.ExpectedAmount is not (> 0 and <= 1_000_000) ||
            correction.Amount is not (> 0 and <= 1_000_000)) {
            return Result.Failure(Errors.Validation.Invalid(nameof(correction), "The item and positive amounts are required."));
        }
        if (correction.IsEstimate) {
            MealAiItem? estimate = meal.AiSessions.SelectMany(static session => session.Items)
                .FirstOrDefault(item => item.Id.Value == correction.ItemId && item.Resolution != MealAiItemResolution.Rejected);
            if (estimate is null || estimate.Amount != correction.ExpectedAmount) {
                return Result.Failure(MealErrors.Changed());
            }
            return estimate.TryScalePortion(correction.Amount) ? Result.Success() :
                Result.Failure(Errors.Validation.Invalid(nameof(correction), "The new portion is outside supported nutrition limits."));
        }

        MealItem? item = meal.Items.FirstOrDefault(item => item.Id.Value == correction.ItemId);
        if (item is null || item.Amount != correction.ExpectedAmount) {
            return Result.Failure(MealErrors.Changed());
        }

        if (item.ProductId.HasValue) {
            item.UpdateProductQuantity(ProductUnitQuantity.FromUnits(correction.Amount));
        } else {
            item.UpdateRecipeServings(RecipeServingQuantity.FromServings(correction.Amount));
        }
        return Result.Success();
    }
}
