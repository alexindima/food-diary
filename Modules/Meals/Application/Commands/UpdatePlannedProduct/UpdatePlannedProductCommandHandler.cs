using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedProduct;

public sealed class UpdatePlannedProductCommandHandler(
    ICurrentUserAccessService access,
    IMealReadRepository reads,
    IMealWriteRepository writes,
    IMealNutritionService nutrition)
    : ICommandHandler<UpdatePlannedProductCommand, Result<PlannedProductEntry>> {
    public async Task<Result<PlannedProductEntry>> Handle(UpdatePlannedProductCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<PlannedProductEntry>(owner.Error);
        }
        if (command.Amount is not (> 0 and <= ProductUnitQuantity.MaxValue)) {
            return Result.Failure<PlannedProductEntry>(Errors.Validation.Invalid(nameof(command.Amount), "Invalid product quantity."));
        }

        Result<MealId> mealId = RequiredIdParser.Parse(command.MealId, MealErrors.NotFound(command.MealId), static value => new MealId(value));
        if (mealId.IsFailure) {
            return RequiredIdParser.ToFailure<PlannedProductEntry, MealId>(mealId);
        }
        Meal? meal = await reads.GetByIdAsync(mealId.Value, owner.Value, includeItems: true, asTracking: true, cancellationToken);
        if (meal is null) {
            return Result.Failure<PlannedProductEntry>(MealErrors.NotFound(command.MealId));
        }
        if (meal.SourcePlanMealId is null || meal.Items.Count != 1 || meal.AiSessions.Count != 0 ||
            meal.Items.Single() is not { IsProduct: true, HasNutritionSnapshot: true, SnapshotUnit: not null } ||
            !meal.IsNutritionAutoCalculated || !string.Equals(command.ExpectedRevision, meal.GetEditRevision(), StringComparison.Ordinal)) {
            return Result.Failure<PlannedProductEntry>(MealErrors.Changed());
        }

        // Change the original item in place, even if the catalog product has since changed.
        meal.UpdatePlannedProductQuantity(ProductUnitQuantity.FromUnits(command.Amount));
        Result calculated = await MealNutritionApplier.ApplyAsync(meal, owner.Value, nutrition, MealNutritionInput.Automatic, cancellationToken);
        if (calculated.IsFailure) {
            return Result.Failure<PlannedProductEntry>(calculated.Error);
        }

        await writes.UpdateAsync(meal, cancellationToken);
        return Result.Success(PlannedProductEntry.FromMeal(meal));
    }
}
