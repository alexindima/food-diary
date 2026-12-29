using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;

public record GenerateShoppingListCommand(
    Guid? UserId,
    Guid PlanId,
    int? FromDay = null,
    int? DayCount = null) : ICommand<Result<ShoppingListModel>>, IUserRequest, ISerializableReplayableCommand {
    public AtomicOperation? Operation { get; init; }
}
