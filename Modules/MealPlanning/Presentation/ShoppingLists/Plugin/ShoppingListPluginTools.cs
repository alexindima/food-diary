using System.ComponentModel;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.ChangeShoppingListItems;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetCurrentShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingListById;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingLists;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Mappings;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Plugin;

[McpServerToolType]
public sealed class ShoppingListPluginTools(ISender sender, IHttpContextAccessor http, RecipePluginLinks links) {
    private const string ReadSecurity = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.ReadShoppingListsScope + "\"]}]";
    private const string UpdateSecurity = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.UpdateShoppingListsScope + "\"]}]";

    [McpServerTool(Name = RecipePluginAccess.ShoppingListTool, Title = "Create shopping list", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.ShoppingListScope + "\"]}]")]
    [Description("Create a separate FoodDiary shopping list. Leave out ingredients the user says they already have.")]
    public async Task<CallToolResult> CreateShoppingListAsync(
        string name, IReadOnlyList<PluginShoppingItem> items, CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(name) || items is not { Count: > 0 } || items.Count > 100 ||
            items.Any(static item => item is null || string.IsNullOrWhiteSpace(item.Name))) {
            return Error("Provide a list name and shopping items with valid names.");
        }

        var webRequest = new CreateShoppingListHttpRequest(name, items.Select(static item => new ShoppingListItemHttpRequest(
            Id: null, ProductId: null, item.Name, Amount: null, Unit: null, Category: null, Aisle: null, Note: item.AmountText)).ToArray());
        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Result<ShoppingListModel> result = await sender.Send(webRequest.ToCommand(owner), cancellationToken);
        if (result.IsFailure) {
            return Error("FoodDiary could not save this list. Check the list and item details.");
        }

        ShoppingListModel list = result.Value;
        return Reply(new {
            id = list.Id,
            name = list.Name,
            items = list.Items.Select(static item => new { name = item.Name, amountText = item.Note }),
            shoppingListsUrl = links.ShoppingLists.AbsoluteUri,
        });
    }

    [McpServerTool(Name = RecipePluginAccess.GetShoppingListTool, Title = "Open FoodDiary shopping list", ReadOnly = true, Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = ReadSecurity)]
    [Description("Read a connected account's current or selected shopping list, or find saved lists by name to choose one.")]
    public async Task<CallToolResult> GetShoppingListAsync(CancellationToken cancellationToken,
        [Description("ID of a saved list. Omit to read the current list or search by name.")] Guid? listId = null,
        [Description("Find lists by part of their name. Returns matches with IDs to open.")] string? name = null) {
        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        if (!string.IsNullOrWhiteSpace(name)) {
            if (listId.HasValue || name.Trim().Length > 128) {
                return Error("Use a list ID or a name of up to 128 characters.");
            }
            Result<IReadOnlyList<ShoppingListSummaryModel>> matches = await sender.Send(
                new GetShoppingListsQuery(owner, PageSize: 12, Search: name), cancellationToken);
            return matches.IsFailure ? Error("FoodDiary could not search your lists.") : Reply(new {
                matches = matches.Value.Select(static list => new { id = list.Id, name = list.Name }),
            });
        }

        Result<ShoppingListModel> result = listId is Guid id
            ? await sender.Send(new GetShoppingListByIdQuery(owner, id), cancellationToken)
            : await sender.Send(new GetCurrentShoppingListQuery(owner), cancellationToken);
        if (result.IsFailure) {
            return Error("FoodDiary could not find that shopping list in the connected account.");
        }
        ShoppingListModel list = result.Value;
        return Reply(new {
            id = list.Id,
            name = list.Name,
            revision = list.Revision,
            items = list.Items.Select(static item => new {
                id = item.Id,
                name = item.Name,
                amount = item.Amount,
                unit = item.Unit,
                note = item.Note,
                isChecked = item.IsChecked,
            }),
            shoppingListsUrl = links.ShoppingLists.AbsoluteUri,
        });
    }

    [McpServerTool(Name = RecipePluginAccess.AddShoppingItemsTool, Title = "Add items to a FoodDiary shopping list",
        ReadOnly = false, Destructive = false, OpenWorld = false, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = UpdateSecurity)]
    [Description("Append new items to a selected FoodDiary shopping list after the user asks. Existing items and quantities are preserved.")]
    public async Task<CallToolResult> AddShoppingItemsAsync(Guid listId,
        [Description("The revision returned by get_shopping_list for this list.")] string expectedRevision,
        IReadOnlyList<PluginShoppingItem> items, CancellationToken cancellationToken) {
        if (items is not { Count: > 0 } || items.Count > 100 ||
            items.Any(static item => item is null || string.IsNullOrWhiteSpace(item.Name))) {
            return Error("Provide between 1 and 100 entries with valid item names.");
        }
        var change = new ShoppingListItemChange.Append([.. items.Select(static item =>
            new ShoppingListItemChange.NewItem(item.Name, item.AmountText))]);
        return await ChangeItemsAsync(listId, expectedRevision, change, cancellationToken);
    }

    [McpServerTool(Name = RecipePluginAccess.SetShoppingItemCheckedTool, Title = "Set a FoodDiary item's purchased status",
        ReadOnly = false, Destructive = true, OpenWorld = false, Idempotent = true)]
    [McpMeta("securitySchemes", JsonValue = UpdateSecurity)]
    [Description("Set or clear the purchased mark of one identified item after the user asks. The other items are preserved.")]
    public Task<CallToolResult> SetShoppingItemCheckedAsync(Guid listId, Guid itemId,
        [Description("The revision returned by get_shopping_list for this list.")] string expectedRevision,
        bool isChecked, CancellationToken cancellationToken) =>
        ChangeItemsAsync(listId, expectedRevision, new ShoppingListItemChange.SetChecked(itemId, isChecked), cancellationToken);

    private async Task<CallToolResult> ChangeItemsAsync(
        Guid listId, string expectedRevision, ShoppingListItemChange change, CancellationToken cancellationToken) {
        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        Result<ShoppingListModel> result = await sender.Send(
            new ChangeShoppingListItemsCommand(owner, listId, expectedRevision, change), cancellationToken);
        if (result.IsFailure) {
            return Error(result.Error.Code switch {
                "ShoppingList.RevisionConflict" => "This list changed. Open it again before making changes.",
                "ShoppingList.NotFound" or "ShoppingList.ItemNotFound" => "FoodDiary could not find the requested list or item in your account.",
                _ => "FoodDiary could not update the list. Check the selected list and item details.",
            });
        }
        return Reply(new {
            id = result.Value.Id,
            revision = result.Value.Revision,
            shoppingListsUrl = links.ShoppingLists.AbsoluteUri,
        });
    }

    private static CallToolResult Reply<T>(T value) {
        JsonElement payload = JsonSerializer.SerializeToElement(value);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static CallToolResult Error(string text) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = text }],
    };

    public sealed record PluginShoppingItem(string Name, string? AmountText = null);
}
