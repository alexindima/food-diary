using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;

public sealed class DeleteMealCommandHandler(
    IMealReadRepository mealReadRepository,
    IMealWriteRepository mealWriteRepository,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<DeleteMealCommand, Result> {
    public async Task<Result> Handle(DeleteMealCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return Result.Failure(userIdResult.Error);
        }

        Result<MealId> mealIdResult = RequiredIdParser.Parse(
            command.MealId,
            nameof(command.MealId),
            "Meal id must not be empty.",
            value => new MealId(value));
        if (mealIdResult.IsFailure) {
            return RequiredIdParser.ToFailure(mealIdResult);
        }

        UserId userId = userIdResult.Value;
        MealId mealId = mealIdResult.Value;

        Meal? meal = await mealReadRepository.GetByIdAsync(
            mealId,
            userId,
            includeItems: true,
            asTracking: true,
            cancellationToken: cancellationToken);

        if (meal is null) {
            return Result.Failure(MealErrors.NotFound(command.MealId));
        }

        string? expected = command.ExpectedPlanEntryRevision ?? command.ExpectedRevision;
        if (!string.Equals(expected, meal.GetEditRevision(), StringComparison.Ordinal)) {
            return Result.Failure(MealErrors.Changed());
        }

        // Only an untouched single-item entry can be removed from the plan shortcut.
        // Deleting anything the plan editor cannot display must go through the diary.
        if (command.ExpectedPlanEntryRevision is not null &&
            (meal.SourcePlanMealId is null || meal.Items.Count != 1 || meal.AiSessions.Count != 0 ||
             !meal.IsNutritionAutoCalculated || meal.Comment is not null || meal.ImageUrl is not null ||
             meal.ImageAssetId.HasValue || meal.PreMealSatietyLevel != 0 || meal.PostMealSatietyLevel != 0)) {
            return Result.Failure(MealErrors.Changed());
        }

        await mealWriteRepository.DeleteAsync(meal, cancellationToken);
        return Result.Success();
    }
}
