using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewShoppingList;

public sealed record PreviewShoppingListQuery(Guid? UserId, Guid PlanId, int? FromDay, int? DayCount)
    : IQuery<Result<IReadOnlyList<PlannedIngredientModel>>>, IUserRequest;
