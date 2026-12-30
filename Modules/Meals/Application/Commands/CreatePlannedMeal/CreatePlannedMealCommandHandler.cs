using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.CreatePlannedMeal;

public sealed class CreatePlannedMealCommandHandler(
    ICurrentUserAccessService access,
    IPlannedMealReader plans,
    IUserLocalDayReader calendar,
    TimeProvider clock,
    IMealNutritionService nutrition,
    IMealWriteRepository writes,
    IMealAchievementEvaluationRequest evaluations,
    IRecentItemUsageRecorder recent)
    : ICommandHandler<CreatePlannedMealCommand, Result<PlannedMealEntry>> {
    public async Task<Result<PlannedMealEntry>> Handle(CreatePlannedMealCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<PlannedMealEntry>(owner.Error);
        }
        if (command.PlanMealId == Guid.Empty || command.RecipeId == Guid.Empty || command.Date == default ||
            string.IsNullOrWhiteSpace(command.ExpectedRecipeRevision)) {
            return Result.Failure<PlannedMealEntry>(Errors.Validation.Required("PlannedMeal"));
        }

        PlannedMealSource? source = await plans.GetSourceAsync(owner.Value, command.PlanMealId, command.Date, cancellationToken);
        if (source is null || source.RecipeId.Value != command.RecipeId || source.AlreadyLogged) {
            return Result.Failure<PlannedMealEntry>(MealErrors.Changed());
        }

        TimeZoneInfo zone = await calendar.GetTimeZoneAsync(owner.Value, cancellationToken);
        if (PlannedMealTime.Resolve(command.Date, clock.GetUtcNow().UtcDateTime, zone) is not { } instant) {
            return Result.Failure<PlannedMealEntry>(Errors.Validation.Invalid(nameof(command.Date), "Invalid calendar date."));
        }
        var meal = Meal.Create(owner.Value, instant, source.MealType);
        var item = new MealItemInput(ProductId: null, command.RecipeId, command.Servings) {
            ExpectedRecipeRevision = command.ExpectedRecipeRevision,
        };
        Result contents = MealManualItemAppender.Add(meal, [item]);
        if (contents.IsFailure) {
            return Result.Failure<PlannedMealEntry>(contents.Error);
        }
        meal.AttributeToPlan(command.PlanMealId, command.Date);
        Result calculated = await MealNutritionApplier.ApplyAsync(meal, owner.Value, nutrition, MealNutritionInput.Automatic, cancellationToken);
        if (calculated.IsFailure) {
            return Result.Failure<PlannedMealEntry>(calculated.Error);
        }

        await writes.AddAsync(meal, cancellationToken);
        await evaluations.EnqueueAsync(owner.Value, cancellationToken);
        await recent.RegisterUsageAsync(owner.Value, [], [source.RecipeId], cancellationToken);
        return Result.Success(PlannedMealEntry.FromMeal(meal));
    }
}
