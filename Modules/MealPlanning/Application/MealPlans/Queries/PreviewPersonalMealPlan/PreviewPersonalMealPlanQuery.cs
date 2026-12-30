using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewPersonalMealPlan;

public sealed record PreviewPersonalMealPlanQuery(
    Guid? UserId, string Name, IReadOnlyList<PersonalPlanMealInput> Meals)
    : IQuery<Result<PersonalPlanPreviewModel>>, IUserRequest {
    public IReadOnlyList<PersonalPlanProductInput> Products { get; init; } = [];
}
