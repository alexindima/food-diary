using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Models;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;

public sealed class GetMealPlansQueryHandler(
    IMealPlanReadModelRepository mealPlanRepository,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetMealPlansQuery, Result<PagedResponse<MealPlanSummaryModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 3);

    public async Task<Result<PagedResponse<MealPlanSummaryModel>>> Handle(
        GetMealPlansQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<MealPlanSummaryModel>>(userIdResult);
        }

        DietType? dietTypeFilter = EnumFilterParser.ParseOptional<DietType>(query.DietType);

        (IReadOnlyList<MealPlanSummaryReadModel> items, int total) = await snapshots.ExecuteAsync(SnapshotBudget,
            token => mealPlanRepository.GetPageSummaryReadModelsAsync(
                userIdResult.Value, dietTypeFilter, query.Page, query.Limit, query.IsCurated, token),
            cancellationToken);
        int totalPages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)query.Limit);
        return Result.Success(new PagedResponse<MealPlanSummaryModel>(
            items.Select(plan => plan.ToSummaryModel()).ToArray(), query.Page, query.Limit, totalPages, total));
    }
}
