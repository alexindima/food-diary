using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Responses;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ShoppingListRevisionApiTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() { PropertyNameCaseInsensitive = true };

    [RequiresDockerFact]
    public async Task DuplicateAndAlreadyClaimedItemIds_AreRejectedWithoutReplacingTheListAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAsync(client));
        const string lists = "/api/v1/shopping-lists";
        ShoppingListItemHttpRequest first = NewItem("Oats", 1) with { Id = Guid.NewGuid() };
        ShoppingListItemHttpRequest second = NewItem("Milk", 2) with { Id = Guid.NewGuid() };
        ShoppingListItemHttpRequest duplicate = second with { Id = first.Id };
        using HttpResponseMessage invalid = await client.PostAsJsonAsync(lists,
            new CreateShoppingListHttpRequest("Invalid", [first, duplicate]));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        using HttpResponseMessage created = await client.PostAsJsonAsync(lists,
            new CreateShoppingListHttpRequest("Original", [first, second]));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        ShoppingListHttpResponse? list = await created.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(list);
        string route = $"{lists}/{list.Id}";
        using HttpResponseMessage patch = await client.PatchAsJsonAsync(route,
            new UpdateShoppingListHttpRequest("Invalid", [first, duplicate], list.Revision));
        Assert.Equal(HttpStatusCode.BadRequest, patch.StatusCode);
        using HttpResponseMessage reuse = await client.PostAsJsonAsync(lists,
            new CreateShoppingListHttpRequest("Another list", [first]));
        Assert.Equal(HttpStatusCode.Conflict, reuse.StatusCode);

        ShoppingListHttpResponse other = await CreateListAsync(client);
        string otherRoute = $"{lists}/{other.Id}";
        using HttpResponseMessage replace = await client.PatchAsJsonAsync(otherRoute,
            new UpdateShoppingListHttpRequest("Would remove the original row", [second], other.Revision));
        Assert.Equal(HttpStatusCode.Conflict, replace.StatusCode);
        Assert.Equal(other.Revision, (await GetListAsync(client, otherRoute)).Revision);
        ShoppingListHttpResponse persisted = await GetListAsync(client, route);
        Assert.Equal(list.Revision, persisted.Revision);
        Assert.Collection(persisted.Items,
            item => Assert.Equal(first.Id, item.Id),
            item => Assert.Equal(second.Id, item.Id));
    }

    [RequiresDockerFact]
    public async Task CheckingProductAfterCatalogUnitChange_PreservesTheShoppingQuantityAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAsync(client));
        using HttpResponseMessage product = await client.PostAsJsonAsync("/api/v1/products", new {
            name = "Walnuts",
            productType = "Other",
            baseUnit = "G",
            baseAmount = 100,
            defaultPortionAmount = 100,
            caloriesPerBase = 150,
            proteinsPerBase = 5,
            fatsPerBase = 7,
            carbsPerBase = 20,
            fiberPerBase = 1,
            alcoholPerBase = 0,
            visibility = "Private",
        });
        Assert.Equal(HttpStatusCode.Created, product.StatusCode);
        JsonElement data = await product.Content.ReadFromJsonAsync<JsonElement>();
        Guid productId = data.GetProperty("id").GetGuid();
        ShoppingListItemHttpRequest row = NewItem("Walnuts", 1) with { ProductId = productId, Amount = 250, Unit = "G" };
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/shopping-lists",
            new CreateShoppingListHttpRequest("Weekly", [row]));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        ShoppingListHttpResponse? list = await created.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(list);
        string route = $"/api/v1/shopping-lists/{list.Id}";
        using HttpResponseMessage change = await client.PatchAsJsonAsync($"/api/v1/products/{productId}", new {
            baseUnit = "Pcs",
            baseAmount = 1,
            defaultPortionAmount = 1,
            expectedRevision = data.GetProperty("revision").GetString(),
            caloriesPerBase = 15,
            proteinsPerBase = 0.5,
            fatsPerBase = 0.7,
            carbsPerBase = 2,
            fiberPerBase = 0.1,
            alcoholPerBase = 0,
        });
        Assert.Equal(HttpStatusCode.OK, change.StatusCode);

        ShoppingListItemHttpRequest check = ToRequest(Assert.Single(list.Items)) with { IsChecked = true };
        using HttpResponseMessage updated = await client.PatchAsJsonAsync(route,
            new UpdateShoppingListHttpRequest(Name: null, [check], list.Revision));
        Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
        ShoppingListItemHttpResponse persisted = Assert.Single((await GetListAsync(client, route)).Items);
        Assert.Multiple(
            () => Assert.True(persisted.IsChecked),
            () => Assert.Equal(250, persisted.Amount),
            () => Assert.Equal("G", persisted.Unit));
    }

    [RequiresDockerFact]
    public async Task HiddenProduct_AllowsExistingListEditsButRejectsNewAndReplacedLinksAsync() {
        using HttpClient owner = factory.CreateClient();
        using HttpClient shopper = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(owner, await RegisterAsync(owner));
        AuthenticationResponseCookies.ApplyBrowserSession(shopper, await RegisterAsync(shopper));
        using HttpResponseMessage created = await owner.PostAsJsonAsync("/api/v1/products", new {
            name = "Walnuts",
            productType = "Other",
            baseUnit = "G",
            baseAmount = 100,
            defaultPortionAmount = 100,
            caloriesPerBase = 150,
            proteinsPerBase = 5,
            fatsPerBase = 7,
            carbsPerBase = 20,
            fiberPerBase = 1,
            alcoholPerBase = 0,
            visibility = "Public",
        });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        JsonElement product = await created.Content.ReadFromJsonAsync<JsonElement>();
        Guid productId = product.GetProperty("id").GetGuid();
        ShoppingListItemHttpRequest nuts = NewItem("Walnuts", 1) with { ProductId = productId, Amount = 250, Unit = "G" };
        ShoppingListItemHttpRequest water = NewItem("Water", 2) with { IsChecked = true };
        using HttpResponseMessage response = await shopper.PostAsJsonAsync("/api/v1/shopping-lists",
            new CreateShoppingListHttpRequest("Groceries", [nuts, water]));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        ShoppingListHttpResponse? list = await response.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(list);
        string route = $"/api/v1/shopping-lists/{list.Id}";

        using HttpResponseMessage hide = await owner.PatchAsJsonAsync($"/api/v1/products/{productId}", new {
            visibility = "Private",
            expectedRevision = product.GetProperty("revision").GetString(),
        });
        Assert.Equal(HttpStatusCode.OK, hide.StatusCode);
        ShoppingListHttpResponse before = await GetListAsync(shopper, route);
        ShoppingListItemHttpRequest saved = ToRequest(before.Items.Single(item => item.ProductId == productId));
        await AssertRepeatWithHiddenProductAsync(shopper, saved, before);
        ShoppingListItemHttpRequest uncheck = ToRequest(before.Items.Single(item => item.ProductId is null)) with {
            IsChecked = false,
            CheckedOnUtc = null,
        };
        using HttpResponseMessage edit = await shopper.PatchAsJsonAsync(route,
            new UpdateShoppingListHttpRequest(Name: null, [saved, uncheck], before.Revision));
        Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
        ShoppingListHttpResponse after = await GetListAsync(shopper, route);
        Assert.NotEqual(before.Revision, after.Revision, StringComparer.Ordinal);
        Assert.Collection(after.Items,
            row => Assert.Equal(saved, ToRequest(row)),
            row => Assert.Equal(uncheck, ToRequest(row)));

        foreach (Guid? otherId in new Guid?[] { null, Guid.NewGuid(), uncheck.Id }) {
            ShoppingListItemHttpRequest unauthorized = nuts with { Id = otherId, SortOrder = 2 };
            using HttpResponseMessage rejected = await shopper.PatchAsJsonAsync(route,
                new UpdateShoppingListHttpRequest("Must not apply", [saved, unauthorized], after.Revision));
            Assert.Equal(HttpStatusCode.NotFound, rejected.StatusCode);
            ErrorPayload? error = await rejected.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);
            Assert.Equal("Product.NotAccessible", error?.Error);
            Assert.Equal(after.Revision, (await GetListAsync(shopper, route)).Revision);
        }
    }

    [RequiresDockerFact]
    public async Task SequentialStaleSnapshotReturnsConflictWithoutRemovingCommittedItemsAsync() {
        using HttpClient firstClient = factory.CreateClient();
        using HttpClient secondClient = factory.CreateClient();
        string token = await RegisterAsync(firstClient);
        AuthenticationResponseCookies.ApplyBrowserSession(firstClient, token);
        AuthenticationResponseCookies.ApplyBrowserSession(secondClient, token);
        ShoppingListHttpResponse created = await CreateListAsync(firstClient);
        string route = $"/api/v1/shopping-lists/{created.Id}";
        ShoppingListHttpResponse firstSnapshot = await GetListAsync(firstClient, route);
        ShoppingListHttpResponse staleSnapshot = await GetListAsync(secondClient, route);
        Assert.Equal(created.Revision, firstSnapshot.Revision);
        Assert.Equal(firstSnapshot.Revision, staleSnapshot.Revision);
        var firstRequest = new UpdateShoppingListHttpRequest(Name: null,
            [.. firstSnapshot.Items.Select(ToRequest), NewItem("Added by A", 1)], firstSnapshot.Revision);
        var staleRequest = new UpdateShoppingListHttpRequest("Must not rename",
            [.. staleSnapshot.Items.Select(ToRequest), NewItem("Added by B", 1)], staleSnapshot.Revision);

        using HttpResponseMessage firstWrite = await firstClient.PatchAsJsonAsync(route, firstRequest);
        Assert.Equal(HttpStatusCode.OK, firstWrite.StatusCode);
        ShoppingListHttpResponse? firstResponse = await firstWrite.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(firstResponse);
        ShoppingListHttpResponse committed = await GetListAsync(firstClient, route);
        Assert.Equal(firstResponse.Revision, committed.Revision);
        Assert.NotEqual(firstSnapshot.Revision, committed.Revision, StringComparer.Ordinal);
        Assert.Contains(committed.Items, item => string.Equals(item.Name, "Added by A", StringComparison.Ordinal));

        // A's response and authoritative GET have both completed before B writes
        // its older body. A database-only concurrent transaction check is insufficient.
        using HttpResponseMessage staleWrite = await secondClient.PatchAsJsonAsync(route, staleRequest);
        Assert.Equal(HttpStatusCode.Conflict, staleWrite.StatusCode);
        ErrorPayload? error = await staleWrite.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);
        Assert.NotNull(error);
        Assert.Equal("ShoppingList.RevisionConflict", error.Error);
        ShoppingListHttpResponse afterConflict = await GetListAsync(firstClient, route);
        Assert.Equal(committed.Revision, afterConflict.Revision);
        Assert.Equal(created.Name, afterConflict.Name);
        Assert.Equal(2, afterConflict.Items.Count);
        Assert.Contains(afterConflict.Items, item => string.Equals(item.Name, "Added by A", StringComparison.Ordinal));
        Assert.DoesNotContain(afterConflict.Items, item => string.Equals(item.Name, "Added by B", StringComparison.Ordinal));

        // A newly read baseline is accepted for a legitimate subsequent edit.
        using HttpResponseMessage checkedWrite = await firstClient.PatchAsJsonAsync(route,
            new UpdateShoppingListHttpRequest(Name: null,
                [.. afterConflict.Items.Select(item => ToRequest(item) with {
                    IsChecked = true,
                    CheckedOnUtc = new DateTime(1999, 12, 31, 23, 59, 59, DateTimeKind.Utc).AddTicks(9999999),
                })], afterConflict.Revision));
        Assert.Equal(HttpStatusCode.OK, checkedWrite.StatusCode);
        ShoppingListHttpResponse? checkedResponse = await checkedWrite.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(checkedResponse);
        ShoppingListHttpResponse checkedPersisted = await GetListAsync(firstClient, route);
        Assert.Equal(checkedResponse.Revision, checkedPersisted.Revision);
        Assert.All(checkedPersisted.Items, item => Assert.True(item.IsChecked));
    }

    [RequiresDockerTheory]
    [InlineData(null, true)]
    [InlineData(null, false)]
    [InlineData("", false)]
    [InlineData(" ", false)]
    [InlineData("not-a-revision", false)]
    [InlineData("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", false)]
    public async Task MissingOrMalformedRevisionReturnsBadRequestAndPreservesListAsync(string? revision, bool omitRevision) {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAsync(client));
        ShoppingListHttpResponse created = await CreateListAsync(client);
        string route = $"/api/v1/shopping-lists/{created.Id}";
        object payload = omitRevision
            ? new { name = "Must not apply", items = Array.Empty<object>() }
            : new { name = "Must not apply", items = Array.Empty<object>(), expectedRevision = revision };

        using HttpResponseMessage response = await client.PatchAsJsonAsync(route, payload);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        ShoppingListHttpResponse persisted = await GetListAsync(client, route);
        Assert.Equal(created.Revision, persisted.Revision);
        Assert.Equal(created.Name, persisted.Name);
        Assert.Single(persisted.Items);
    }

    [RequiresDockerFact]
    public async Task ForeignOwnerCannotUseAnotherListsRevisionAsync() {
        using HttpClient owner = factory.CreateClient();
        using HttpClient stranger = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(owner, await RegisterAsync(owner));
        AuthenticationResponseCookies.ApplyBrowserSession(stranger, await RegisterAsync(stranger));
        ShoppingListHttpResponse created = await CreateListAsync(owner);
        string route = $"/api/v1/shopping-lists/{created.Id}";

        using HttpResponseMessage response = await stranger.PatchAsJsonAsync(route,
            new UpdateShoppingListHttpRequest("Must not apply", [], created.Revision));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(created.Revision, (await GetListAsync(owner, route)).Revision);
    }

    [RequiresDockerFact]
    public async Task RenameAndClearKeepTheirExistingOptionalFieldOmissionContractAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAsync(client));
        ShoppingListHttpResponse created = await CreateListAsync(client);
        string route = $"/api/v1/shopping-lists/{created.Id}";
        using HttpResponseMessage rename = await client.PatchAsJsonAsync(route,
            new { name = "Renamed", expectedRevision = created.Revision });
        Assert.Equal(HttpStatusCode.OK, rename.StatusCode);
        ShoppingListHttpResponse renamed = await GetListAsync(client, route);
        Assert.Equal("Renamed", renamed.Name);
        Assert.Single(renamed.Items);

        using HttpResponseMessage clear = await client.PatchAsJsonAsync(route,
            new { items = Array.Empty<object>(), expectedRevision = renamed.Revision });
        Assert.Equal(HttpStatusCode.OK, clear.StatusCode);
        ShoppingListHttpResponse cleared = await GetListAsync(client, route);
        Assert.Equal("Renamed", cleared.Name);
        Assert.Empty(cleared.Items);
    }

    [RequiresDockerFact]
    public async Task CreateCurrentDetailAndOverviewExposeTheSameCommittedRevisionAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAsync(client));
        ShoppingListHttpResponse created = await CreateListAsync(client);
        Assert.Matches("^[0-9a-f]{64}$", created.Revision);
        Assert.Equal(created.Revision, (await GetListAsync(client, $"/api/v1/shopping-lists/{created.Id}")).Revision);
        Assert.Equal(created.Revision, (await GetListAsync(client, "/api/v1/shopping-lists/current")).Revision);
        using HttpResponseMessage overviewResponse = await client.GetAsync("/api/v1/shopping-lists/overview");
        Assert.Equal(HttpStatusCode.OK, overviewResponse.StatusCode);
        ShoppingListOverviewHttpResponse? overview = await overviewResponse.Content.ReadFromJsonAsync<ShoppingListOverviewHttpResponse>(JsonOptions);
        Assert.NotNull(overview);
        Assert.NotNull(overview.SelectedList);
        Assert.Equal(created.Revision, overview.SelectedList.Revision);
    }

    private static async Task AssertRepeatWithHiddenProductAsync(
        HttpClient shopper,
        ShoppingListItemHttpRequest saved,
        ShoppingListHttpResponse original) {
        const string lists = "/api/v1/shopping-lists";
        var request = new CreateShoppingListHttpRequest("Repeat", [saved with { Id = null }]);
        using HttpResponseMessage strict = await shopper.PostAsJsonAsync(lists, request);
        Assert.Equal(HttpStatusCode.NotFound, strict.StatusCode);

        using HttpResponseMessage repeated = await shopper.PostAsJsonAsync(lists, request with { AllowUnlinkedProducts = true });
        Assert.Equal(HttpStatusCode.Created, repeated.StatusCode);
        ShoppingListHttpResponse? copy = await repeated.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(copy);
        Assert.NotEqual(original.Id, copy.Id);
        ShoppingListItemHttpResponse row = Assert.Single((await GetListAsync(shopper, $"{lists}/{copy.Id}")).Items);
        Assert.NotEqual(saved.Id, row.Id);
        Assert.Equal(saved with { Id = row.Id, ProductId = null }, ToRequest(row));
        Assert.Equal(original.Revision, (await GetListAsync(shopper, $"{lists}/{original.Id}")).Revision);
    }

    private static async Task<string> RegisterAsync(HttpClient client) {
        using HttpResponseMessage registration = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest($"shopping-revision-{Guid.NewGuid():N}@example.com", "Password123!", "en"));
        Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
        AuthPayload? payload = await registration.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions);
        Assert.NotNull(payload);
        Assert.False(string.IsNullOrWhiteSpace(payload.SessionId));
        return AuthenticationResponseCookies.ReadBrowserSession(registration);
    }

    private static async Task<ShoppingListHttpResponse> CreateListAsync(HttpClient client) {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/shopping-lists",
            new CreateShoppingListHttpRequest("Revision test list", [NewItem("Original", 0)]));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        ShoppingListHttpResponse? list = await response.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(list);
        return list;
    }

    private static async Task<ShoppingListHttpResponse> GetListAsync(HttpClient client, string route) {
        using HttpResponseMessage response = await client.GetAsync(route);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        ShoppingListHttpResponse? list = await response.Content.ReadFromJsonAsync<ShoppingListHttpResponse>(JsonOptions);
        Assert.NotNull(list);
        return list;
    }

    private static ShoppingListItemHttpRequest NewItem(string name, int order) =>
        new(Id: null, ProductId: null, name, 1, "Pcs", Category: null, Aisle: null, Note: null,
            IsChecked: false, CheckedOnUtc: null, order);

    private static ShoppingListItemHttpRequest ToRequest(ShoppingListItemHttpResponse item) =>
        new(item.Id, item.ProductId, item.Name, item.Amount, item.Unit, item.Category,
            item.Aisle, item.Note, item.IsChecked, item.CheckedOnUtc, item.SortOrder);

    [ExcludeFromCodeCoverage]
    private sealed record AuthPayload(string SessionId);

    [ExcludeFromCodeCoverage]
    private sealed record ErrorPayload(string Error);
}
