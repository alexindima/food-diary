using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Application.Commands.ConnectWearable;
using FoodDiary.Modules.Wearables.Application.Commands.DisconnectWearable;
using FoodDiary.Modules.Wearables.Application.Commands.SyncWearableData;
using FoodDiary.Modules.Wearables.Application.Queries.GetWearableAuthUrl;
using FoodDiary.Modules.Wearables.Application.Queries.GetWearableConnections;
using FoodDiary.Modules.Wearables.Application.Queries.GetWearableDailySummary;
using FoodDiary.Modules.Wearables.Presentation.Mappings;
using FoodDiary.Modules.Wearables.Presentation.Requests;
using FoodDiary.Modules.Wearables.Presentation.Responses;

namespace FoodDiary.Modules.Wearables.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class WearableHttpMappingsTests {
    private const string RequestId = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    private const string RequestHash = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

    [Fact]
    public void ToQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetWearableConnectionsQuery query = WearableHttpMappings.ToQuery(userId);

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void ToAuthUrlQuery_MapsProviderAndState() {
        var userId = Guid.NewGuid();

        GetWearableAuthUrlQuery query = WearableHttpMappings.ToAuthUrlQuery(userId, "fitbit", "state123");

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal("fitbit", query.Provider),
            () => Assert.Equal("state123", query.State));
    }

    [Fact]
    public void ToDailySummaryQuery_MapsUserIdAndDate() {
        var userId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);

        GetWearableDailySummaryQuery query = WearableHttpMappings.ToDailySummaryQuery(userId, date);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(date, query.Date);
    }

    [Fact]
    public void ConnectWearableRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var request = new ConnectWearableHttpRequest("auth-code-123", "state-123");

        ConnectWearableCommand command = request.ToCommand(userId, "fitbit", RequestId, RequestHash);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal("fitbit", command.Provider),
            () => Assert.Equal("auth-code-123", command.Code),
            () => Assert.Equal("state-123", command.State),
            () => Assert.Equal(RequestId, command.RequestId),
            () => Assert.Equal(RequestHash, command.RequestHash));
    }

    [Fact]
    public void ToDisconnectCommand_MapsUserIdAndProvider() {
        var userId = Guid.NewGuid();

        DisconnectWearableCommand command = WearableHttpMappings.ToDisconnectCommand(userId, "garmin", "revision");

        Assert.Equal(userId, command.UserId);
        Assert.Equal("garmin", command.Provider);
    }

    [Fact]
    public void ToSyncCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);

        SyncWearableDataCommand command = WearableHttpMappings.ToSyncCommand(userId, "fitbit", date);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal("fitbit", command.Provider),
            () => Assert.Equal(date, command.Date));
    }

    [Fact]
    public void WearableConnectionModel_ToHttpResponse_MapsAllFields() {
        DateTime syncedAt = DateTime.UtcNow;
        DateTime connectedAt = DateTime.UtcNow.AddDays(-30);
        var model = new WearableConnectionModel("fitbit", "ext-user-1", IsActive: true, syncedAt, connectedAt, "revision");

        WearableConnectionHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal("fitbit", response.Provider),
            () => Assert.Equal("ext-user-1", response.ExternalUserId),
            () => Assert.True(response.IsActive),
            () => Assert.Equal(syncedAt, response.LastSyncedAtUtc),
            () => Assert.Equal(connectedAt, response.ConnectedAtUtc));
    }

    [Fact]
    public void WearableConnectionModelList_ToHttpResponse_MapsAllItems() {
        var models = new List<WearableConnectionModel> {
            new("fitbit", "ext-1", IsActive: true, LastSyncedAtUtc: null, DateTime.UtcNow, "revision"),
            new("garmin", "ext-2", IsActive: false, LastSyncedAtUtc: null, DateTime.UtcNow, "revision"),
        };

        IReadOnlyList<WearableConnectionHttpResponse> responses = models.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(2, responses.Count),
            () => Assert.Equal("fitbit", responses[0].Provider),
            () => Assert.Equal("garmin", responses[1].Provider));
    }

    [Fact]
    public void WearableDailySummaryModel_ToHttpResponse_MapsAllFields() {
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);
        var model = new WearableDailySummaryModel(date, 8500, 72, 350, 45, 420);

        WearableDailySummaryHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(date, response.Date),
            () => Assert.Equal(8500, response.Steps),
            () => Assert.Equal(72, response.HeartRate),
            () => Assert.Equal(350, response.CaloriesBurned),
            () => Assert.Equal(45, response.ActiveMinutes),
            () => Assert.Equal(420, response.SleepMinutes));
    }
}
