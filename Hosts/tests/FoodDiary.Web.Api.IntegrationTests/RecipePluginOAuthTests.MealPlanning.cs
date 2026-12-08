using System.Text.Json;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    public async Task MealPlanningUsesScopedRecipeReadsAndTargetedShoppingListUpdates() {
        using HttpClient browser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient otherBrowser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient oauth = CreateBrowser(Origin, cookies: false);
        await RegisterBrowserAsync(browser);
        await RegisterBrowserAsync(otherBrowser);
        const string legacyScopes = RecipePluginAccess.RecipeScope + " " + RecipePluginAccess.ShoppingListScope;
        const string readScopes = RecipePluginAccess.ReadRecipesScope + " " + RecipePluginAccess.ReadShoppingListsScope;
        string legacy = (await ConnectAsync(browser, oauth, legacyScopes)).GetProperty("access_token").GetString()!;
        string reader = (await ConnectAsync(browser, oauth, readScopes)).GetProperty("access_token").GetString()!;
        string otherReader = (await ConnectAsync(otherBrowser, oauth, readScopes + " " + RecipePluginAccess.UpdateShoppingListsScope))
            .GetProperty("access_token").GetString()!;
        string full = (await ConnectAsync(browser, oauth, legacyScopes + " " + readScopes + " " + RecipePluginAccess.UpdateShoppingListsScope))
            .GetProperty("access_token").GetString()!;

        using HttpRequestMessage listTools = CreateMcpRequest(full, "tools/list", new { _meta = McpClientMetadata() });
        using HttpResponseMessage discovery = await oauth.SendAsync(listTools);
        JsonElement tools = (await ReadMcpResultAsync(discovery)).GetProperty("tools");
        Assert.Collection(tools.EnumerateArray().OrderBy(tool => tool.GetProperty("name").GetString(), StringComparer.Ordinal),
            tool => AssertTool(tool, RecipePluginAccess.AddShoppingItemsTool, RecipePluginAccess.UpdateShoppingListsScope, ["expectedRevision", "items", "listId"]),
            tool => AssertTool(tool, RecipePluginAccess.ShoppingListTool, RecipePluginAccess.ShoppingListScope, ["items", "name"]),
            tool => AssertTool(tool, RecipePluginAccess.GetRecipeTool, RecipePluginAccess.ReadRecipesScope, ["recipeId"], readOnly: true),
            tool => AssertTool(tool, RecipePluginAccess.GetShoppingListTool, RecipePluginAccess.ReadShoppingListsScope, [], readOnly: true),
            tool => AssertTool(tool, RecipePluginAccess.RecipeTool, RecipePluginAccess.RecipeScope, ["name", "servings", "steps"]),
            tool => AssertTool(tool, RecipePluginAccess.SearchRecipesTool, RecipePluginAccess.ReadRecipesScope, [], readOnly: true),
            tool => AssertTool(tool, RecipePluginAccess.SetShoppingItemCheckedTool, RecipePluginAccess.UpdateShoppingListsScope,
                ["expectedRevision", "isChecked", "itemId", "listId"], destructive: true));

        Guid recipeId = SavedId(await CallAsync(oauth, legacy, RecipePluginAccess.RecipeTool, RecipeArguments()));
        Guid listId = SavedId(await CallAsync(oauth, legacy, RecipePluginAccess.ShoppingListTool, ShoppingListArguments()));
        JsonElement denied = await CallAsync(oauth, legacy, RecipePluginAccess.GetRecipeTool, new { recipeId });
        Assert.False(IsToolSuccess(denied));
        Assert.Contains(RecipePluginAccess.ReadRecipesScope, denied.GetProperty("_meta").GetRawText(), StringComparison.Ordinal);
        Assert.False(IsToolSuccess(await CallAsync(oauth, otherReader, RecipePluginAccess.GetRecipeTool, new { recipeId })));
        Assert.False(IsToolSuccess(await CallAsync(oauth, otherReader, RecipePluginAccess.GetShoppingListTool, new { listId })));

        JsonElement recipe = Payload(await CallAsync(oauth, reader, RecipePluginAccess.GetRecipeTool, new { recipeId }));
        JsonElement search = Payload(await CallAsync(oauth, reader, RecipePluginAccess.SearchRecipesTool, new { query = "Beans", source = "mine" }));
        JsonElement catalog = Payload(await CallAsync(oauth, reader, RecipePluginAccess.SearchRecipesTool, new { query = "Beans", source = "catalog" }));
        JsonElement namedList = Payload(await CallAsync(oauth, reader, RecipePluginAccess.GetShoppingListTool, new { name = "Dinner shopping" }));
        Assert.Multiple(
            () => Assert.Equal(2, recipe.GetProperty("servings").GetInt32()),
            () => Assert.Equal("250 g", recipe.GetProperty("steps")[0].GetProperty("ingredients")[0].GetProperty("amountText").GetString()),
            () => Assert.Equal(recipeId, Assert.Single(search.GetProperty("recipes").EnumerateArray()).GetProperty("id").GetGuid()),
            () => Assert.DoesNotContain(catalog.GetProperty("recipes").EnumerateArray(), match => match.GetProperty("id").GetGuid() == recipeId),
            () => Assert.Equal(listId, Assert.Single(namedList.GetProperty("matches").EnumerateArray()).GetProperty("id").GetGuid()));

        JsonElement list = Payload(await CallAsync(oauth, reader, RecipePluginAccess.GetShoppingListTool, new { }));
        Guid itemId = list.GetProperty("items")[0].GetProperty("id").GetGuid();
        string revision = list.GetProperty("revision").GetString()!;
        var append = new { listId, expectedRevision = revision, items = new[] { new { name = "Limes", amountText = "2" } } };
        Assert.False(IsToolSuccess(await CallAsync(oauth, reader, RecipePluginAccess.AddShoppingItemsTool, append)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, otherReader, RecipePluginAccess.AddShoppingItemsTool, append)));
        JsonElement added = Payload(await CallAsync(oauth, full, RecipePluginAccess.AddShoppingItemsTool, append));
        JsonElement replay = Payload(await CallAsync(oauth, full, RecipePluginAccess.AddShoppingItemsTool, append));
        Assert.Equal(added.GetProperty("revision").GetString(), replay.GetProperty("revision").GetString());

        var stale = new { listId, itemId, expectedRevision = revision, isChecked = true };
        Assert.False(IsToolSuccess(await CallAsync(oauth, full, RecipePluginAccess.SetShoppingItemCheckedTool, stale)));
        JsonElement checkedList = Payload(await CallAsync(oauth, full, RecipePluginAccess.SetShoppingItemCheckedTool, new {
            listId,
            itemId,
            expectedRevision = added.GetProperty("revision").GetString(),
            isChecked = true,
        }));
        JsonElement snapshot = Payload(await CallAsync(oauth, reader, RecipePluginAccess.GetShoppingListTool, new { listId }));
        Assert.Equal(checkedList.GetProperty("revision").GetString(), snapshot.GetProperty("revision").GetString());
        Assert.Collection(snapshot.GetProperty("items").EnumerateArray(),
            beans => {
                Assert.Equal(itemId, beans.GetProperty("id").GetGuid());
                Assert.Equal("250 g", beans.GetProperty("note").GetString());
                Assert.True(beans.GetProperty("isChecked").GetBoolean());
            },
            limes => {
                Assert.Equal("Limes", limes.GetProperty("name").GetString());
                Assert.False(limes.GetProperty("isChecked").GetBoolean());
            });
        _ = Payload(await CallAsync(oauth, full, RecipePluginAccess.SetShoppingItemCheckedTool, new {
            listId,
            itemId,
            expectedRevision = snapshot.GetProperty("revision").GetString(),
            isChecked = false,
        }));
        JsonElement uncheckedList = Payload(await CallAsync(oauth, reader, RecipePluginAccess.GetShoppingListTool, new { listId }));
        Assert.False(uncheckedList.GetProperty("items")[0].GetProperty("isChecked").GetBoolean());
    }

    private static JsonElement Payload(JsonElement result) {
        Assert.True(IsToolSuccess(result), ToolMessage(result));
        return result.GetProperty("structuredContent");
    }
}
