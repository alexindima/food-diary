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
        Result<Meal> copy = await MealRepeater.CreateAsync(
            values.SourceMeal, command.TargetDate, values.MealType, command.Servings, mealNutritionService, cancellationToken);
        if (copy.IsFailure) {
            return Result.Failure<MealModel>(copy.Error);
        }

        Meal newMeal = copy.Value;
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

        if (!MealRepeater.IsValidServings(command.Servings)) {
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

        Result<MealType?> mealTypeResult = EnumValueParser.ParseOptional<MealType>(
            command.MealType ?? sourceMeal.MealType?.ToString(),
            "MealType",
            "Unknown meal type value.");
        return mealTypeResult.IsFailure
            ? Result.Failure<RepeatMealValues>(mealTypeResult.Error)
            : Result.Success(new RepeatMealValues(userId, sourceMeal, mealTypeResult.Value));
    }
}
