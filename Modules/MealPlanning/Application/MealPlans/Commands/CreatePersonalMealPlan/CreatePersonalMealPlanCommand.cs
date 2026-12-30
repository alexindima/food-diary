using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.CreatePersonalMealPlan;

public sealed record CreatePersonalMealPlanCommand(
    Guid? UserId, string Name, IReadOnlyList<PersonalPlanMealInput> Meals, string? ExpectedRevision)
    : ICommand<Result<MealPlanModel>>, IUserRequest, ISerializableReplayableCommand {
    public IReadOnlyList<PersonalPlanProductInput> Products { get; init; } = [];
    public AtomicOperation? Operation { get; init; }
}
