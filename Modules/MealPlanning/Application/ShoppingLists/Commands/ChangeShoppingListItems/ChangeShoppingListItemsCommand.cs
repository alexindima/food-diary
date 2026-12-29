using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.ChangeShoppingListItems;

public sealed record ChangeShoppingListItemsCommand(
    Guid? UserId, Guid ShoppingListId, string ExpectedRevision, ShoppingListItemChange Change)
    : ICommand<Result<ShoppingListModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
