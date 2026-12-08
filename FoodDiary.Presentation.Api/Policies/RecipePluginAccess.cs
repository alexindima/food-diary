using System.Globalization;
using System.Security.Claims;

namespace FoodDiary.Presentation.Api.Policies;

public static class RecipePluginAccess {
    public const string ResourcePath = "/api/mcp";
    public const string ResourceMetadataPath = "/.well-known/oauth-protected-resource/api/mcp";
    public const string AuthorizationPath = "/api/oauth/authorize";
    public const string TokenPath = "/api/oauth/token";
    public const string RevocationPath = "/api/oauth/revoke";
    public const string RecipeScope = "recipes:create";
    public const string CreateRecipesWithCoverScope = "recipes:create-with-cover";
    public const string ShoppingListScope = "shopping-lists:create";
    public const string ReadRecipesScope = "recipes:read";
    public const string ReadShoppingListsScope = "shopping-lists:read";
    public const string UpdateShoppingListsScope = "shopping-lists:update";
    public const string ReadProductsScope = "products:read";
    public const string CreateProductsScope = "products:create";
    public const string LogMealsScope = "diary:meals:create";
    public const string LogWaterScope = "diary:hydration:create";
    public const string ReadDiaryEntriesScope = "diary:entries:read";
    public const string UpdateMealsScope = "diary:meals:update";
    public const string UpdateWaterScope = "diary:hydration:update";
    public const string ListDiaryEntriesTool = "list_diary_entries";
    public const string CorrectMealTool = "correct_meal";
    public const string CorrectWaterTool = "correct_water";
    public const string ReadDaySummaryScope = "diary:summary:read";
    public const string SearchProductsTool = "search_products";
    public const string CreateProductTool = "create_private_product";
    public const string LogMealTool = "log_meal";
    public const string LogWaterTool = "log_water";
    public const string GetDaySummaryTool = "get_day_summary";
    public const string RecipeTool = "save_private_recipe";
    public const string RecipeWithCoverTool = "save_private_recipe_with_cover";
    public const string ShoppingListTool = "create_shopping_list";
    public const string SearchRecipesTool = "search_recipes";
    public const string GetRecipeTool = "get_recipe";
    public const string GetShoppingListTool = "get_shopping_list";
    public const string AddShoppingItemsTool = "add_shopping_items";
    public const string SetShoppingItemCheckedTool = "set_shopping_item_checked";
    public const string SubjectClaim = "sub";

    public static IReadOnlyList<string> Scopes { get; } = Array.AsReadOnly<string>([
        RecipeScope, ShoppingListScope, ReadRecipesScope, ReadShoppingListsScope, UpdateShoppingListsScope, CreateRecipesWithCoverScope,
        ReadProductsScope, CreateProductsScope, LogMealsScope, LogWaterScope, ReadDaySummaryScope,
        ReadDiaryEntriesScope, UpdateMealsScope, UpdateWaterScope,
    ]);

    public static bool IsDiaryScope(string scope) => scope is LogMealsScope or LogWaterScope or ReadDaySummaryScope or ReadDiaryEntriesScope or UpdateMealsScope or UpdateWaterScope;

    public static bool TryParseDiaryTimestamp(string? value, out DateTime utc) {
        utc = default;
        if (value is not { Length: >= 20 and <= 40 } || value[10] != 'T' ||
            !(value[^1] == 'Z' || (value[^6] is '+' or '-' && value[^3] == ':')) ||
            !DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out DateTimeOffset timestamp) ||
            timestamp.UtcDateTime.Year is < 1900 or > 9998) {
            return false;
        }

        utc = timestamp.UtcDateTime;
        return true;
    }

    public static string? ScopeFor(string tool) => tool switch {
        RecipeTool => RecipeScope,
        RecipeWithCoverTool => CreateRecipesWithCoverScope,
        ShoppingListTool => ShoppingListScope,
        SearchRecipesTool or GetRecipeTool => ReadRecipesScope,
        GetShoppingListTool => ReadShoppingListsScope,
        AddShoppingItemsTool or SetShoppingItemCheckedTool => UpdateShoppingListsScope,
        SearchProductsTool => ReadProductsScope,
        CreateProductTool => CreateProductsScope,
        LogMealTool => LogMealsScope,
        LogWaterTool => LogWaterScope,
        GetDaySummaryTool => ReadDaySummaryScope,
        ListDiaryEntriesTool => ReadDiaryEntriesScope,
        CorrectMealTool => UpdateMealsScope,
        CorrectWaterTool => UpdateWaterScope,
        _ => null,
    };

    public static Guid GetOwner(ClaimsPrincipal principal) =>
        Guid.TryParse(principal.FindFirstValue(SubjectClaim), out Guid id) && id != Guid.Empty
            ? id : throw new InvalidOperationException("A delegated FoodDiary account is required.");
}
