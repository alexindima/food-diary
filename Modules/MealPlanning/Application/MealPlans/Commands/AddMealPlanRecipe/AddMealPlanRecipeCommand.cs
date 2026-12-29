using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe;

public sealed record AddMealPlanRecipeCommand(
    Guid? UserId, Guid PlanId, Guid RecipeId, string ExpectedRecipeRevision, string MealType,
    IReadOnlyList<MealPlanRecipeDayInput> Days, string ExpectedRevision)
    : ICommand<Result<MealPlanModel>>, IUserRequest, IIdempotentAtomicCommand, ISerializableAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
