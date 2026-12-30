using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewPersonalMealPlan;

public sealed class PreviewPersonalMealPlanQueryHandler(
    IMealPlanCompositionReader composition, ICurrentUserAccessService access, IReadSnapshotExecutor snapshots)
    : IQueryHandler<PreviewPersonalMealPlanQuery, Result<PersonalPlanPreviewModel>> {
    public async Task<Result<PersonalPlanPreviewModel>> Handle(PreviewPersonalMealPlanQuery query, CancellationToken cancellationToken) {
        Result<PersonalPlanDraft> draft = await snapshots.ExecuteAsync(PersonalPlanDraft.SnapshotBudget,
            token => PersonalPlanDraft.BuildAsync(query.UserId, query.Name, query.Meals, query.Products, access, composition, token), cancellationToken);
        return draft.IsFailure ? Result.Failure<PersonalPlanPreviewModel>(draft.Error) : Result.Success(draft.Value.Preview);
    }
}
