using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Queries.GetPlannedMeals;

public sealed class GetPlannedMealsQueryHandler(ICurrentUserAccessService access, IPlannedMealReader plans)
    : IQueryHandler<GetPlannedMealsQuery, Result<IReadOnlyList<PlannedMealEntry>>> {
    public async Task<Result<IReadOnlyList<PlannedMealEntry>>> Handle(GetPlannedMealsQuery query, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(query.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<IReadOnlyList<PlannedMealEntry>>(owner.Error);
        }
        DateOnly end = query.ToDate ?? query.Date;
        if (query.Date == default || end.DayNumber - query.Date.DayNumber is < 0 or >= 31 || query.Limit is < 1 or > 1000) {
            return Result.Failure<IReadOnlyList<PlannedMealEntry>>(Errors.Validation.Invalid(nameof(query.Date), "Invalid meal plan period or limit."));
        }

        IReadOnlyList<PlannedMealEntry> entries = await plans.GetEntriesAsync(owner.Value, query.Date, end, query.Limit + 1, cancellationToken);
        return entries.Count > query.Limit
            ? Result.Failure<IReadOnlyList<PlannedMealEntry>>(Errors.Validation.Invalid(nameof(query.Limit), "Too many entries for this range."))
            : Result.Success(entries);
    }
}
