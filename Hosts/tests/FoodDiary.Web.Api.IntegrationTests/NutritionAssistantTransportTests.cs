using System.Net;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Contracts.Queries.GetEnabledFeatures;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistant;
using FoodDiary.Results;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class NutritionAssistantTransportTests(TransportApiWebApplicationFactory factory)
    : IClassFixture<TransportApiWebApplicationFactory> {
    private const string BasePath = "/api/v1/nutrition-assistant";

    [Theory]
    [InlineData("GET", "")]
    [InlineData("GET", "/availability")]
    [InlineData("POST", "/settings")]
    [InlineData("POST", "/manage")]
    [InlineData("POST", "/messages")]
    public async Task AnonymousRequests_AreRejectedBeforeDispatchAsync(string method, string path) {
        using HttpClient client = factory.CreateClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), BasePath + path);
        using HttpResponseMessage response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task OutsideAudience_DeniesChatAndAllWritesBeforeAssistantDispatchAsync() {
        var owner = Guid.NewGuid();
        ISender sender = Substitute.For<ISender>();
        await using WebApplicationFactory<Program> host = TestHost(owner, sender, accepted: true, enabled: false);
        using HttpClient client = Authenticated(host, owner);
        using HttpResponseMessage read = await client.GetAsync(BasePath);
        Assert.Equal(HttpStatusCode.Forbidden, read.StatusCode);
        foreach (string path in new[] { "/settings", "/manage", "/messages" }) {
            using HttpResponseMessage response = await client.PostAsJsonAsync(BasePath + path, new { revision = 0 });
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
        await sender.Received(4).Send(new GetEnabledFeaturesQuery(owner), Arg.Any<CancellationToken>());
        AssertNoAssistantDispatch(sender);
    }

    [Fact]
    public async Task MissingBodiesAndMissingRevisionsAreRejectedBeforeDispatchAsync() {
        var owner = Guid.NewGuid();
        ISender sender = Substitute.For<ISender>();
        await using WebApplicationFactory<Program> host = TestHost(owner, sender, accepted: true);
        using HttpClient client = Authenticated(host, owner);
        foreach (string path in new[] { "/settings", "/manage", "/messages" }) {
            using HttpResponseMessage response = await client.PostAsJsonAsync<object?>(BasePath + path, value: null);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            using HttpResponseMessage missingRevision = await client.PostAsJsonAsync(BasePath + path,
                new { text = "Lunch?", kind = "clearHistory", accepted = false, operationId = Guid.NewGuid(), language = "en", initiativeMode = "off" });
            Assert.Equal(HttpStatusCode.BadRequest, missingRevision.StatusCode);
        }
        AssertNoAssistantDispatch(sender);
    }

    [Fact]
    public async Task RevokedHealthConsentBlocksDispatchAsync() {
        var owner = Guid.NewGuid();
        ISender sender = Substitute.For<ISender>();
        await using WebApplicationFactory<Program> host = TestHost(owner, sender, accepted: false);
        using HttpClient client = Authenticated(host, owner);
        using HttpResponseMessage send = await client.PostAsJsonAsync(BasePath + "/messages", new { text = "Lunch?" });
        Assert.Equal(HttpStatusCode.Forbidden, send.StatusCode);
        AssertNoAssistantDispatch(sender);
    }

    [Fact]
    public async Task ChatUsesAuthenticatedOwnerAndPreservesOperationIdentityAsync() {
        var owner = Guid.NewGuid();
        var operationId = Guid.NewGuid();
        ISender sender = Substitute.For<ISender>();
        var settings = new AssistantSettings(6, Accepted: true, 0, IncludeGoals: false, MemoryEnabled: false, "off", "en");
        var latest = new AssistantMessage(Guid.NewGuid(), "assistant", "Try beans.", DateTime.UnixEpoch, 0,
            SuggestedMemory: null, SuggestedExperiment: null, Action: null, SuggestedReply: "How do I prepare them?");
        var state = new AssistantState(Enabled: true, CanChat: true, 6, settings, 9, 4, DateTime.UnixEpoch,
            [latest], [], Experiment: null, Initiative: null,
            DiaryEnabled: true, MemoryEnabled: false, InitiativesEnabled: false, ActionsEnabled: true);
        sender.Send(new GetAssistantQuery(owner), Arg.Any<CancellationToken>()).Returns(Result.Success(state));
        sender.Send(new SendAssistantMessageCommand(owner, operationId, 6, "Lunch?", 7, ReportId: null), Arg.Any<CancellationToken>())
            .Returns(Result.Success(state with { Remaining = 8, Revision = 7, Messages = [latest with { SuggestedReply = null }] }));
        await using WebApplicationFactory<Program> host = TestHost(owner, sender, accepted: true);
        using HttpClient client = Authenticated(host, owner);
        using HttpResponseMessage read = await client.GetAsync(BasePath);
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
        Assert.True(read.Headers.CacheControl?.NoStore);
        using var initial = JsonDocument.Parse(await read.Content.ReadAsStringAsync());
        Assert.Equal(latest.SuggestedReply, initial.RootElement["messages"][0]["suggestedReply"].GetString());
        using HttpResponseMessage send = await client.PostAsJsonAsync(BasePath + "/messages", new {
            operationId,
            revision = 6,
            text = "Lunch?",
            onceDiaryDays = 7,
        });
        Assert.Equal(HttpStatusCode.OK, send.StatusCode);
        Assert.True(send.Headers.CacheControl?.NoStore);
        using var result = JsonDocument.Parse(await send.Content.ReadAsStringAsync());
        Assert.Equal(8, result.RootElement["remaining"].GetInt32());
        Assert.Equal(7, result.RootElement["revision"].GetInt64());
        Assert.True(result.RootElement["diaryEnabled"].GetBoolean());
        Assert.False(result.RootElement["memoryEnabled"].GetBoolean());
        Assert.False(result.RootElement["messages"][0].TryGetProperty("suggestedReply", out JsonElement hint) &&
            hint.ValueKind != JsonValueKind.Null);
        await sender.Received(1).Send(new SendAssistantMessageCommand(owner, operationId, 6, "Lunch?", 7, ReportId: null),
            Arg.Any<CancellationToken>());
    }

    private static void AssertNoAssistantDispatch(ISender sender) =>
        Assert.All(sender.ReceivedCalls(), call => Assert.IsType<GetEnabledFeaturesQuery>(call.GetArguments()[0]));

    private WebApplicationFactory<Program> TestHost(Guid owner, ISender sender, bool accepted, bool enabled = true) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services => {
            var keys = new HashSet<string>(StringComparer.Ordinal);
            if (enabled) {
                keys.Add("nutrition-assistant");
            }
            sender.Send(new GetEnabledFeaturesQuery(owner), Arg.Any<CancellationToken>()).Returns(Result.Success<IReadOnlySet<string>>(keys));
            IUserPrivacyStateReader privacy = Substitute.For<IUserPrivacyStateReader>();
            privacy.GetAsync((UserId)owner, Arg.Any<CancellationToken>()).Returns(new UserPrivacyStateModel(
                "test", accepted ? DateTime.UnixEpoch : null, AiAcceptedAtUtc: null, MarketingAcceptedAtUtc: null));
            services.RemoveAll<IUserPrivacyStateReader>();
            services.AddSingleton(privacy);
            services.RemoveAll<ISender>();
            services.AddSingleton(sender);
        }));

    private static HttpClient Authenticated(WebApplicationFactory<Program> host, Guid owner) {
        HttpClient client = host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.ToString());
        return client;
    }

    [Fact]
    public async Task Swagger_DocumentsUserPayloadsAndConflictsAsync() {
        using HttpClient client = factory.CreateClient();
        using var document = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        const string prefix = "/api/v{version}/nutrition-assistant";
        JsonElement paths = document.RootElement["paths"];
        JsonElement schemas = document.RootElement["components"]["schemas"];
        Assert.Equal("#/components/schemas/AssistantStateHttpResponse",
            paths[prefix]["get"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].GetString());
        Assert.Equal("#/components/schemas/AssistantAvailabilityHttpResponse",
            paths[prefix + "/availability"]["get"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].GetString());
        foreach ((string path, string type) in new[] {
                     ("/settings", "AssistantSettingsHttpRequest"),
                     ("/manage", "ManageAssistantHttpRequest"),
                     ("/messages", "AssistantMessageHttpRequest"),
                 }) {
            JsonElement post = paths[prefix + path]["post"];
            Assert.Equal($"#/components/schemas/{type}", post["requestBody"]["content"]["application/json"]["schema"]["$ref"].GetString());
            Assert.Equal("#/components/schemas/AssistantStateHttpResponse",
                post["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].GetString());
            Assert.True(post["responses"].TryGetProperty("409", out _));
            Assert.True(schemas[type]["properties"].TryGetProperty("revision", out _));
            Assert.Contains(schemas[type]["required"].EnumerateArray(), field => field.ValueEquals("revision"));
            Assert.False(schemas[type]["properties"].TryGetProperty("owner", out _));
        }
        Assert.True(paths[prefix + "/messages"]["post"]["responses"].TryGetProperty("429", out _));
        JsonElement fields = schemas["AssistantMessageHttpRequest"]["properties"];
        Assert.Equal("uuid", fields["operationId"]["format"].GetString());
        Assert.False(fields.TryGetProperty("contextJson", out _));
        Assert.False(fields.TryGetProperty("suggestedReply", out _));
        Assert.Equal("string", schemas["AssistantMessageHttpResponse"]["properties"]["suggestedReply"]["type"].GetString());
        Assert.False(schemas["AssistantMessageHttpResponse"]["properties"].TryGetProperty("costMicrousd", out _));
    }
}
