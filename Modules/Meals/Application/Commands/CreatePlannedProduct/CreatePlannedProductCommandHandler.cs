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

namespace FoodDiary.Modules.Meals.Application.Commands.CreatePlannedProduct;

public sealed class CreatePlannedProductCommandHandler(
    ICurrentUserAccessService access,
    IPlannedMealReader plans,
    IUserLocalDayReader calendar,
    TimeProvider clock,
    IMealNutritionService nutrition,
    IMealWriteRepository writes,
    IMealAchievementEvaluationRequest evaluations,
    IRecentItemUsageRecorder recent)
    : ICommandHandler<CreatePlannedProductCommand, Result<PlannedProductEntry>> {
    public async Task<Result<PlannedProductEntry>> Handle(CreatePlannedProductCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<PlannedProductEntry>(owner.Error);
        }
        if (command.PlanProductId == Guid.Empty || command.ProductId == Guid.Empty || command.Date == default ||
            string.IsNullOrWhiteSpace(command.ExpectedUnit) || command.ExpectedMeasurementRevision < 0) {
            return Result.Failure<PlannedProductEntry>(Errors.Validation.Required("PlannedProduct"));
        }

        PlannedProductSource? source = await plans.GetProductSourceAsync(owner.Value, command.PlanProductId, command.Date, cancellationToken);
        if (source is null || source.ProductId.Value != command.ProductId || source.AlreadyLogged) {
            return Result.Failure<PlannedProductEntry>(MealErrors.Changed());
        }

        TimeZoneInfo zone = await calendar.GetTimeZoneAsync(owner.Value, cancellationToken);
        if (PlannedMealTime.Resolve(command.Date, clock.GetUtcNow().UtcDateTime, zone) is not { } instant) {
            return Result.Failure<PlannedProductEntry>(Errors.Validation.Invalid(nameof(command.Date), "Invalid calendar date."));
        }
        var meal = Meal.Create(owner.Value, instant, source.MealType);
        var item = new MealItemInput(command.ProductId, RecipeId: null, command.Amount) {
            ExpectedProductUnit = command.ExpectedUnit,
            ExpectedProductRevision = command.ExpectedMeasurementRevision,
        };
        Result contents = MealManualItemAppender.Add(meal, [item]);
        if (contents.IsFailure) {
            return Result.Failure<PlannedProductEntry>(contents.Error);
        }
        meal.AttributeToPlan(command.PlanProductId, command.Date);
        Result calculated = await MealNutritionApplier.ApplyAsync(meal, owner.Value, nutrition, MealNutritionInput.Automatic, cancellationToken);
        if (calculated.IsFailure) {
            return Result.Failure<PlannedProductEntry>(calculated.Error);
        }

        await writes.AddAsync(meal, cancellationToken);
        await evaluations.EnqueueAsync(owner.Value, cancellationToken);
        await recent.RegisterUsageAsync(owner.Value, [source.ProductId], [], cancellationToken);
        return Result.Success(PlannedProductEntry.FromMeal(meal));
    }
}
