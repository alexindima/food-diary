using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Queries.GetPlannedProducts;

public sealed class GetPlannedProductsQueryHandler(ICurrentUserAccessService access, IPlannedMealReader plans)
    : IQueryHandler<GetPlannedProductsQuery, Result<IReadOnlyList<PlannedProductEntry>>> {
    public async Task<Result<IReadOnlyList<PlannedProductEntry>>> Handle(GetPlannedProductsQuery query, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(query.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<IReadOnlyList<PlannedProductEntry>>(owner.Error);
        }
        DateOnly end = query.ToDate ?? query.Date;
        if (query.Date == default || end.DayNumber - query.Date.DayNumber is < 0 or >= 31 || query.Limit is < 1 or > 1000) {
            return Result.Failure<IReadOnlyList<PlannedProductEntry>>(Errors.Validation.Invalid(nameof(query.Date), "Invalid meal plan period or limit."));
        }

        IReadOnlyList<PlannedProductEntry> entries = await plans.GetProductEntriesAsync(owner.Value, query.Date, end, query.Limit + 1, cancellationToken);
        return entries.Count > query.Limit
            ? Result.Failure<IReadOnlyList<PlannedProductEntry>>(Errors.Validation.Invalid(nameof(query.Limit), "Too many entries for this range."))
            : Result.Success(entries);
    }
}
