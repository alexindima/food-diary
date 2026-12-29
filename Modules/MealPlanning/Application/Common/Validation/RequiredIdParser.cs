using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Common.Validation;

internal static class RequiredIdParser {
    public static Result<MealPlanId> ParseMealPlanId(Guid value) =>
        value == Guid.Empty
            ? Result.Failure<MealPlanId>(MealPlanErrors.InvalidId)
            : Result.Success(new MealPlanId(value));

    public static Result<TId> Parse<TId>(
        Guid value,
        string parameterName,
        string message,
        Func<Guid, TId> createId) =>
        value == Guid.Empty
            ? Result.Failure<TId>(Errors.Validation.Invalid(parameterName, message))
            : Result.Success(createId(value));

    public static Result ToFailure<TId>(Result<TId> idResult) =>
        Result.Failure(idResult.Error);

    public static Result<T> ToFailure<T, TId>(Result<TId> idResult) =>
        Result.Failure<T>(idResult.Error);
}
