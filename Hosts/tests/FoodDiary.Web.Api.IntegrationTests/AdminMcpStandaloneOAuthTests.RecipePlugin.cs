using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Primitives;
using OpenIddict.Abstractions;
using static OpenIddict.Abstractions.OpenIddictConstants;
using static FoodDiary.Web.Api.IntegrationTests.RecipePluginOAuthTests;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class AdminMcpStandaloneOAuthTests {
    [RequiresDockerFact]
    public async Task RecipePluginAndAdminMcpKeepSeparateResourcesOnTheExistingAuthorizationServer() {
        const string recipeClientId = "fooddiary-chatgpt";
        const string recipeCallback = "https://chatgpt.com/connector_platform_oauth_redirect";
        const string draftCallback = "https://chatgpt.com/connector/oauth/fooddiary-draft-test";
        var previousOrigin = new Uri("https://mcp.fooddiary.club/");
        var previousResource = new Uri(previousOrigin, RecipePluginAccess.ResourcePath);
        Uri recipeOrigin = WebOrigin;
        var recipeResource = new Uri(recipeOrigin, RecipePluginAccess.ResourcePath);
        string previousPermission = Permissions.Prefixes.Resource + previousResource.AbsoluteUri;
        string resourcePermission = Permissions.Prefixes.Resource + recipeResource.AbsoluteUri;

        await using (WebApplicationFactory<Program> previousHost = CreateRecipeHost(previousOrigin)) {
            await using AsyncServiceScope previousScope = previousHost.Services.CreateAsyncScope();
            IOpenIddictApplicationManager clients = previousScope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
            object? registered = await clients.FindByClientIdAsync(recipeClientId);
            Assert.NotNull(registered);
            Assert.Contains(previousPermission, await clients.GetPermissionsAsync(registered), StringComparer.Ordinal);
        }

        await using WebApplicationFactory<Program> host = CreateRecipeHost(recipeOrigin, draftCallback);
        using HttpClient recipeApi = CreateStandaloneClient(host, recipeOrigin, cookies: false);
        using HttpClient oauth = CreateStandaloneClient(host, AdminOrigin, cookies: false);
        using HttpClient browser = CreateStandaloneClient(host, WebOrigin, cookies: true);
        using HttpClient operatorBrowser = CreateStandaloneClient(host, WebOrigin, cookies: true);

        JsonElement recipeMetadata = await recipeApi.GetFromJsonAsync<JsonElement>(RecipePluginAccess.ResourceMetadataPath);
        JsonElement adminMetadata = await oauth.GetFromJsonAsync<JsonElement>(AdminMcpAccess.ResourceMetadataPath);
        JsonElement discovery = await oauth.GetFromJsonAsync<JsonElement>(DiscoveryPath);
        Assert.Multiple(
            () => Assert.Equal(recipeResource.AbsoluteUri, recipeMetadata.GetProperty("resource").GetString()),
            () => Assert.Equal(Resource.AbsoluteUri, adminMetadata.GetProperty("resource").GetString()),
            () => Assert.Equal(AdminOrigin.AbsoluteUri, recipeMetadata.GetProperty("authorization_servers")[0].GetString()),
            () => Assert.Equal(AdminOrigin.AbsoluteUri, adminMetadata.GetProperty("authorization_servers")[0].GetString()),
            () => Assert.Equal(AdminOrigin.AbsoluteUri, discovery.GetProperty("issuer").GetString()),
            () => Assert.Equal(new Uri(WebOrigin, RecipePluginAccess.TokenPath).AbsoluteUri, discovery.GetProperty("token_endpoint").GetString()),
            () => Assert.Equal(AdminMcpAccess.Scopes, adminMetadata.GetProperty("scopes_supported").EnumerateArray().Select(scope => scope.GetString()), StringComparer.Ordinal));

        await RegisterBrowserAsync(browser);
        await AssertResourceRejectedAsync(recipeCallback, requestedResource: null);
        await AssertResourceRejectedAsync(draftCallback, previousResource.AbsoluteUri);
        await AssertResourceRejectedAsync(draftCallback, requestedResource: string.Empty);
        string recipeScopes = $"{RecipePluginAccess.RecipeScope} {RecipePluginAccess.ShoppingListScope} {Scopes.OfflineAccess}";
        JsonElement earlierGrant = await ConnectAsync(browser, recipeApi, recipeScopes,
            browserNavigation: true, recipeClientId, recipeCallback, recipeResource, issuer: AdminOrigin);
        using (FormUrlEncodedContent earlierRefresh = CreateRefreshWithoutResource(earlierGrant))
        using (HttpResponseMessage rejected = await recipeApi.PostAsync(RecipePluginAccess.TokenPath, earlierRefresh)) {
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
            Assert.Equal(Errors.InvalidTarget, (await rejected.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        }

        JsonElement recipeGrant = await ConnectAsync(browser, recipeApi, recipeScopes,
            browserNavigation: true, recipeClientId, draftCallback, issuer: AdminOrigin, omitResource: true);
        using FormUrlEncodedContent refresh = CreateRefreshWithoutResource(recipeGrant);
        using HttpResponseMessage renewed = await recipeApi.PostAsync(RecipePluginAccess.TokenPath, refresh);
        Assert.Equal(HttpStatusCode.OK, renewed.StatusCode);
        JsonElement refreshedGrant = await renewed.Content.ReadFromJsonAsync<JsonElement>();
        string recipeToken = refreshedGrant.GetProperty("access_token").GetString()!;

        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        IOpenIddictApplicationManager applications = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
        object? current = await applications.FindByClientIdAsync(recipeClientId);
        Assert.NotNull(current);
        IReadOnlyList<string> registeredPermissions = await applications.GetPermissionsAsync(current);
        Assert.Contains(resourcePermission, registeredPermissions, StringComparer.Ordinal);
        Assert.DoesNotContain(previousPermission, registeredPermissions, StringComparer.Ordinal);
        Assert.True(await applications.ValidateRedirectUriAsync(current, recipeCallback));
        Assert.True(await applications.ValidateRedirectUriAsync(current, draftCallback));
        Assert.False(await applications.ValidateRedirectUriAsync(current, draftCallback + "-other"));

        IUserRoleMembershipService roles = scope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>();
        await roles.EnsureRoleAsync(factory.Operator.Id, RoleNames.Admin);
        try {
            await CookieAuthenticationScenario.LoginAsync(operatorBrowser, factory.Operator.Email!);
            JsonElement adminGrant = await ConnectAsync(operatorBrowser, oauth, AdminMcpAccess.ReadUsersScope,
                browserNavigation: true, AdminMcpAccess.ClientId, Callback, Resource);
            string adminToken = adminGrant.GetProperty("access_token").GetString()!;
            using HttpResponseMessage lookup = await SendMcpAsync(oauth, adminToken, LookupTool,
                new { email = factory.Operator.Email }, AdminMcpAccess.ResourcePath);
            Assert.Equal(factory.Operator.Id.Value, (await ReadMcpResultAsync(lookup)).GetProperty("structuredContent").GetProperty("userId").GetGuid());

            using HttpResponseMessage crossedRecipe = await SendMcpAsync(recipeApi, adminToken, RecipePluginAccess.RecipeTool, RecipeArguments());
            using HttpResponseMessage crossedAdmin = await SendMcpAsync(oauth, recipeToken, LookupTool,
                new { email = factory.Operator.Email }, AdminMcpAccess.ResourcePath);
            Assert.Equal(HttpStatusCode.Unauthorized, crossedRecipe.StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, crossedAdmin.StatusCode);
        } finally {
            await roles.RemoveRoleAsync(factory.Operator.Id, RoleNames.Admin);
        }

        using HttpResponseMessage recipe = await SendMcpAsync(recipeApi, recipeToken, RecipePluginAccess.RecipeTool, RecipeArguments());
        using HttpResponseMessage shopping = await SendMcpAsync(recipeApi, recipeToken, RecipePluginAccess.ShoppingListTool, ShoppingListArguments());
        JsonElement savedRecipe = (await ReadMcpResultAsync(recipe)).GetProperty("structuredContent");
        JsonElement savedShopping = (await ReadMcpResultAsync(shopping)).GetProperty("structuredContent");
        Assert.Equal("Private", savedRecipe.GetProperty("visibility").GetString());
        Assert.Equal(WebOrigin.Host, new Uri(savedRecipe.GetProperty("editUrl").GetString()!).Host);
        Assert.Equal(WebOrigin.Host, new Uri(savedShopping.GetProperty("shoppingListsUrl").GetString()!).Host);

        using HttpResponseMessage recipeRead = await browser.GetAsync($"/api/v1/recipes/{savedRecipe.GetProperty("id").GetGuid():D}");
        using HttpResponseMessage shoppingRead = await browser.GetAsync($"/api/v1/shopping-lists/{savedShopping.GetProperty("id").GetGuid():D}");
        Assert.Equal(HttpStatusCode.OK, recipeRead.StatusCode);
        Assert.Equal(HttpStatusCode.OK, shoppingRead.StatusCode);

        async Task AssertResourceRejectedAsync(string callback, string? requestedResource) {
            (Dictionary<string, string> parameters, _) = CreateAuthorization(RecipePluginAccess.RecipeScope, recipeClientId, callback);
            if (requestedResource is null) {
                parameters.Remove(Parameters.Resource);
            } else {
                parameters[Parameters.Resource] = requestedResource;
            }

            using HttpResponseMessage rejected = await browser.GetAsync(AuthorizationUrl(parameters));
            if (requestedResource is not null && rejected.StatusCode == HttpStatusCode.BadRequest) {
                Assert.Null(rejected.Headers.Location);
                string error = await rejected.Content.ReadAsStringAsync();
                Assert.True(error.Contains(Errors.InvalidTarget, StringComparison.Ordinal) ||
                    error.Contains(Errors.InvalidRequest, StringComparison.Ordinal));
                return;
            }
            Assert.Equal(HttpStatusCode.Redirect, rejected.StatusCode);
            Uri redirect = Assert.IsType<Uri>(rejected.Headers.Location, exactMatch: false);
            Assert.Equal(callback, redirect.GetLeftPart(UriPartial.Path));
            Dictionary<string, StringValues> query = QueryHelpers.ParseQuery(redirect.Query);
            Assert.Equal(Errors.InvalidTarget, query[Parameters.Error].ToString());
            Assert.False(query.ContainsKey(Parameters.Code));
        }

        FormUrlEncodedContent CreateRefreshWithoutResource(JsonElement grant) => new(new Dictionary<string, string>(StringComparer.Ordinal) {
            [Parameters.ClientId] = recipeClientId,
            [Parameters.RefreshToken] = grant.GetProperty("refresh_token").GetString()!,
            [Parameters.GrantType] = GrantTypes.RefreshToken,
        });

        WebApplicationFactory<Program> CreateRecipeHost(Uri origin, string? additionalRedirect = null) => factory.WithWebHostBuilder(builder => {
            builder.UseSetting("AllowedHosts", $"{WebOrigin.Host};{AdminOrigin.Host};{origin.Host}");
            builder.UseSetting("RecipePlugin:Enabled", "true");
            builder.UseSetting("RecipePlugin:UseAdminMcpAuthorizationServer", "true");
            builder.UseSetting("RecipePlugin:Issuer", origin.AbsoluteUri);
            builder.UseSetting("RecipePlugin:WebOrigin", WebOrigin.AbsoluteUri);
            builder.UseSetting("RecipePlugin:ClientId", recipeClientId);
            builder.UseSetting("RecipePlugin:RedirectUri", recipeCallback);
            builder.UseSetting("RecipePlugin:AdditionalRedirectUri", additionalRedirect);
        });
    }
}
