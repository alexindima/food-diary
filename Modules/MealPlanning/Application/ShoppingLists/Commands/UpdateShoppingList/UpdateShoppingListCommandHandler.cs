using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Mappings;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;

using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Services;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.UpdateShoppingList;

public sealed class UpdateShoppingListCommandHandler(
    IShoppingListWriteRepository shoppingListRepository,
    IProductShoppingReadService productLookupService,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<UpdateShoppingListCommand, Result<ShoppingListModel>> {
    public async Task<Result<ShoppingListModel>> Handle(
        UpdateShoppingListCommand command,
        CancellationToken cancellationToken) {
        Result<ShoppingListId> shoppingListIdResult = RequiredIdParser.Parse(
            command.ShoppingListId,
            nameof(command.ShoppingListId),
            "Shopping list id must not be empty.",
            value => new ShoppingListId(value));
        if (shoppingListIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<ShoppingListModel, ShoppingListId>(shoppingListIdResult);
        }

        Result<UserId> validationResult = await ValidateCommandAsync(command, cancellationToken);
        if (validationResult.IsFailure) {
            return Result.Failure<ShoppingListModel>(validationResult.Error);
        }

        UserId userId = validationResult.Value;
        ShoppingListId shoppingListId = shoppingListIdResult.Value;
        ShoppingList? list = await shoppingListRepository.GetByIdAsync(
            shoppingListId,
            userId,
            includeItems: true,
            asTracking: true,
            cancellationToken: cancellationToken);

        if (list is null) {
            return Result.Failure<ShoppingListModel>(ShoppingListErrors.NotFound(command.ShoppingListId));
        }

        if (!string.Equals(command.ExpectedRevision, list.ToModel().Revision, StringComparison.Ordinal)) {
            return Result.Failure<ShoppingListModel>(ShoppingListErrors.RevisionConflict());
        }

        Result itemsResult = await ApplyItemsAsync(command, userId, list, cancellationToken);
        if (itemsResult.IsFailure) {
            return Result.Failure<ShoppingListModel>(itemsResult.Error);
        }

        if (!string.IsNullOrWhiteSpace(command.Name)) {
            list.UpdateName(command.Name);
        }

        await shoppingListRepository.UpdateAsync(list, cancellationToken);
        return Result.Success(list.ToModel());
    }

    private static Result ValidateCommandShape(UpdateShoppingListCommand command) {
        if (string.IsNullOrWhiteSpace(command.Name) && command.Items is null) {
            return Result.Failure(Errors.Validation.Required(nameof(command.Items)));
        }

        if (command.Name?.Trim().Length > ShoppingListInputLimits.NameMaxLength) {
            return Result.Failure(
                Errors.Validation.Invalid(nameof(command.Name), $"Name must be at most {ShoppingListInputLimits.NameMaxLength} characters."));
        }

        if (string.IsNullOrWhiteSpace(command.ExpectedRevision)) {
            return Result.Failure(Errors.Validation.Required(nameof(command.ExpectedRevision)));
        }

        if (!ShoppingListRevision.IsValid(command.ExpectedRevision)) {
            return Result.Failure(Errors.Validation.Invalid(nameof(command.ExpectedRevision), "ExpectedRevision must be a 64-character lowercase hexadecimal revision."));
        }

        return Result.Success();
    }

    private async Task<Result<UserId>> ValidateCommandAsync(UpdateShoppingListCommand command, CancellationToken cancellationToken) {
        Result commandResult = ValidateCommandShape(command);
        if (commandResult.IsFailure) {
            return Result.Failure<UserId>(commandResult.Error);
        }

        return await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
    }

    private async Task<Result> ApplyItemsAsync(
        UpdateShoppingListCommand command,
        UserId userId,
        ShoppingList list,
        CancellationToken cancellationToken) {
        if (command.Items is null) {
            return Result.Success();
        }

        Result<IReadOnlyList<ShoppingListItemData>> itemsResult = await ShoppingListItemBuilder.BuildItemsAsync(
            command.Items,
            userId,
            productLookupService,
            list,
            allowUnlinkedProducts: false,
            cancellationToken);

        if (itemsResult.IsFailure) {
            return Result.Failure(itemsResult.Error);
        }

        // Free slots before adding replacements so a full list can still be edited.
        HashSet<ShoppingListItemId> retainedItemIds = [.. itemsResult.Value
            .Where(static item => item.Id.HasValue).Select(static item => item.Id!.Value)];
        list.RemoveItemsExcept(retainedItemIds);

        foreach (ShoppingListItemData item in itemsResult.Value) {
            ShoppingListItem? existing = item.Id.HasValue ? list.FindItem(item.Id.Value) : null;
            if (existing is null) {
                list.AddItemWithQuantity(
                    item.Name,
                    item.ProductId,
                    ShoppingQuantity.FromFields(item.Amount, item.Unit),
                    item.Category,
                    item.IsChecked,
                    item.SortOrder,
                    item.Aisle,
                    item.Note,
                    item.CheckedOnUtc,
                    item.Id);
                continue;
            }

            existing.UpdateWithQuantity(
                item.Name,
                item.ProductId,
                ShoppingQuantity.FromFields(item.Amount, item.Unit),
                item.Category,
                item.Aisle,
                item.Note,
                item.IsChecked,
                item.CheckedOnUtc,
                item.SortOrder);
        }

        return Result.Success();
    }
}
