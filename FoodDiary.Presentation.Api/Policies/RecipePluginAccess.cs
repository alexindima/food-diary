using System.Security.Claims;

namespace FoodDiary.Presentation.Api.Policies;

public static class RecipePluginAccess {
    public const string ResourcePath = "/api/mcp";
    public const string ResourceMetadataPath = "/.well-known/oauth-protected-resource/api/mcp";
    public const string AuthorizationPath = "/api/oauth/authorize";
    public const string TokenPath = "/api/oauth/token";
    public const string RevocationPath = "/api/oauth/revoke";
    public const string RecipeScope = "recipes:create";
    public const string ShoppingListScope = "shopping-lists:create";
    public const string ReadRecipesScope = "recipes:read";
    public const string ReadShoppingListsScope = "shopping-lists:read";
    public const string UpdateShoppingListsScope = "shopping-lists:update";
    public const string RecipeTool = "save_private_recipe";
    public const string ShoppingListTool = "create_shopping_list";
    public const string SearchRecipesTool = "search_recipes";
    public const string GetRecipeTool = "get_recipe";
    public const string GetShoppingListTool = "get_shopping_list";
    public const string AddShoppingItemsTool = "add_shopping_items";
    public const string SetShoppingItemCheckedTool = "set_shopping_item_checked";
    public const string SubjectClaim = "sub";

    public static IReadOnlyList<string> Scopes { get; } = Array.AsReadOnly<string>([
        RecipeScope, ShoppingListScope, ReadRecipesScope, ReadShoppingListsScope, UpdateShoppingListsScope,
    ]);

    public static string? ScopeFor(string tool) => tool switch {
        RecipeTool => RecipeScope,
        ShoppingListTool => ShoppingListScope,
        SearchRecipesTool or GetRecipeTool => ReadRecipesScope,
        GetShoppingListTool => ReadShoppingListsScope,
        AddShoppingItemsTool or SetShoppingItemCheckedTool => UpdateShoppingListsScope,
        _ => null,
    };

    public static Guid GetOwner(ClaimsPrincipal principal) =>
        Guid.TryParse(principal.FindFirstValue(SubjectClaim), out Guid id) && id != Guid.Empty
            ? id : throw new InvalidOperationException("A delegated FoodDiary account is required.");
}
