using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Mappings;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.ChangeShoppingListItems;

public sealed class ChangeShoppingListItemsCommandHandler(
    IShoppingListWriteRepository repository, ICurrentUserAccessService currentUserAccess)
    : ICommandHandler<ChangeShoppingListItemsCommand, Result<ShoppingListModel>> {
    public async Task<Result<ShoppingListModel>> Handle(ChangeShoppingListItemsCommand command, CancellationToken cancellationToken) {
        Result<ShoppingListId> listId = RequiredIdParser.Parse(command.ShoppingListId, nameof(command.ShoppingListId),
            "Shopping list id must not be empty.", static value => new ShoppingListId(value));
        if (listId.IsFailure) {
            return RequiredIdParser.ToFailure<ShoppingListModel, ShoppingListId>(listId);
        }
        if (!ShoppingListRevision.IsValid(command.ExpectedRevision)) {
            return Result.Failure<ShoppingListModel>(
                Errors.Validation.Invalid(nameof(command.ExpectedRevision), "Provide the current shopping list revision."));
        }

        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(command.UserId, currentUserAccess, cancellationToken);
        if (user.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ShoppingListModel>(user);
        }
        ShoppingList? list = await repository.GetByIdAsync(listId.Value, user.Value,
            includeItems: true, asTracking: true, cancellationToken);
        if (list is null) {
            return Result.Failure<ShoppingListModel>(ShoppingListErrors.NotFound(command.ShoppingListId));
        }
        if (!string.Equals(command.ExpectedRevision, list.ToModel().Revision, StringComparison.Ordinal)) {
            return Result.Failure<ShoppingListModel>(ShoppingListErrors.RevisionConflict());
        }

        return command.Change switch {
            ShoppingListItemChange.Append append => Append(list, append.Items),
            ShoppingListItemChange.SetChecked check => SetChecked(list, check),
            _ => Result.Failure<ShoppingListModel>(Errors.Validation.Required(nameof(command.Change))),
        };
    }

    private static Result<ShoppingListModel> Append(ShoppingList list, IReadOnlyList<ShoppingListItemChange.NewItem> items) {
        if (items.Count == 0 || items.Count > ShoppingListInputLimits.ItemsMaxCount - list.Items.Count ||
            items.Any(static item => string.IsNullOrWhiteSpace(item.Name) ||
                item.Name.Trim().Length > ShoppingListInputLimits.ItemNameMaxLength ||
                item.AmountText?.Trim().Length > ShoppingListInputLimits.NoteMaxLength)) {
            return Result.Failure<ShoppingListModel>(
                Errors.Validation.Invalid(nameof(items), "Check item names, quantities, and the number of entries in the list."));
        }
        int lastOrder = list.Items.Select(static item => item.SortOrder).DefaultIfEmpty(-1).Max();
        foreach (ShoppingListItemChange.NewItem item in items) {
            if (lastOrder < int.MaxValue) {
                lastOrder++;
            }
            list.AddItemWithQuantity(item.Name, productId: null, ShoppingQuantity.FromFields(amount: null, unit: null),
                category: null, isChecked: false, sortOrder: lastOrder, note: item.AmountText);
        }
        return Result.Success(list.ToModel());
    }

    private static Result<ShoppingListModel> SetChecked(ShoppingList list, ShoppingListItemChange.SetChecked change) {
        Result<ShoppingListItemId> itemId = RequiredIdParser.Parse(change.ItemId, nameof(change.ItemId),
            "Shopping list item id must not be empty.", static value => new ShoppingListItemId(value));
        if (itemId.IsFailure) {
            return RequiredIdParser.ToFailure<ShoppingListModel, ShoppingListItemId>(itemId);
        }
        return list.SetItemChecked(itemId.Value, change.IsChecked)
            ? Result.Success(list.ToModel())
            : Result.Failure<ShoppingListModel>(new Error("ShoppingList.ItemNotFound", "The item was not found in this list.", ErrorKind.NotFound));
    }
}
