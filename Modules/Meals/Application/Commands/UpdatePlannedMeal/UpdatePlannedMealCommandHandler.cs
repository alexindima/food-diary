using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedMeal;

public sealed class UpdatePlannedMealCommandHandler(
    ICurrentUserAccessService access,
    IMealReadRepository reads,
    IMealWriteRepository writes,
    IMealNutritionService nutrition)
    : ICommandHandler<UpdatePlannedMealCommand, Result<PlannedMealEntry>> {
    public async Task<Result<PlannedMealEntry>> Handle(UpdatePlannedMealCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<PlannedMealEntry>(owner.Error);
        }
        if (command.Servings is not (> 0 and <= 1_000_000)) {
            return Result.Failure<PlannedMealEntry>(Errors.Validation.Invalid(nameof(command.Servings), "Invalid serving count."));
        }

        Result<MealId> mealId = RequiredIdParser.Parse(command.MealId, MealErrors.NotFound(command.MealId), static value => new MealId(value));
        if (mealId.IsFailure) {
            return RequiredIdParser.ToFailure<PlannedMealEntry, MealId>(mealId);
        }
        Meal? meal = await reads.GetByIdAsync(mealId.Value, owner.Value, includeItems: true, asTracking: true, cancellationToken);
        if (meal is null) {
            return Result.Failure<PlannedMealEntry>(MealErrors.NotFound(command.MealId));
        }
        if (meal.SourcePlanMealId is null || meal.Items.Count != 1 || !meal.Items.Single().IsRecipe || meal.AiSessions.Count != 0 ||
            !meal.IsNutritionAutoCalculated || !string.Equals(command.ExpectedRevision, meal.GetEditRevision(), StringComparison.Ordinal)) {
            return Result.Failure<PlannedMealEntry>(MealErrors.Changed());
        }

        // Change the original item in place, even if the catalog recipe has since changed.
        meal.Items.Single().UpdateRecipeServings(RecipeServingQuantity.FromServings(command.Servings));
        Result calculated = await MealNutritionApplier.ApplyAsync(meal, owner.Value, nutrition, MealNutritionInput.Automatic, cancellationToken);
        if (calculated.IsFailure) {
            return Result.Failure<PlannedMealEntry>(calculated.Error);
        }

        await writes.UpdateAsync(meal, cancellationToken);
        return Result.Success(PlannedMealEntry.FromMeal(meal));
    }
}
