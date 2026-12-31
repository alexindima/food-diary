using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Results;
using FoodDiary.Modules.DailyAdvices.Contracts.Models;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;
using FoodDiary.Modules.Dietologist.Application.Commands.DisconnectDietologist;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientGoals;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientProfile;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClients;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationsForClient;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;
using FoodDiary.Modules.Dietologist.Presentation.Controllers;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Dietologist.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class DietologistClientsControllerTests {
    [Fact]
    public async Task GetMyClients_SendsQueryAndReturnsClients() {
        ClientSummaryModel client = CreateClient();
        IRequest<Result<IReadOnlyList<ClientSummaryModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<ClientSummaryModel>>([client]), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetMyClients(userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        List<ClientSummaryHttpResponse> response = Assert.IsType<List<ClientSummaryHttpResponse>>(ok.Value);
        Assert.Single(response);
        Assert.Equal(client.UserId, response[0].UserId);
        GetMyClientsQuery query = Assert.IsType<GetMyClientsQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public async Task GetClientProfile_ReturnsTheRequestedClientCalendarSignalsAndCounts() {
        ClientSummaryModel client = CreateClient();
        var userId = Guid.NewGuid();
        var today = new DateOnly(2026, 12, 4);
        var model = new ClientProfileModel(client, "Asia/Tokyo", today,
            [new("status", client.UserId, client.FirstName, "DiaryInactivity", "High", "NoRecentDiaryEntries",
                client.AcceptedAtUtc, SnoozedUntilUtc: null)], 12, 75,
            [new(Guid.NewGuid(), userId, client.UserId, "Pending", Details: null, DueAtUtc: null, Status: default,
                IsOverdue: false, client.AcceptedAtUtc, StatusChangedAtUtc: null)],
            new(Guid.NewGuid(), userId, DietologistFirstName: null, DietologistLastName: null, "Advice",
                IsRead: true, client.AcceptedAtUtc, ReadAtUtc: null,
                HasUnreadReplies: true, LastClientReplyText: "Reply"));
        IRequest<Result<ClientProfileModel>>? sentRequest = null;
        DietologistClientsController controller = CreateController(
            SubstituteSender.Create(Result.Success(model), request => sentRequest = request));

        IActionResult result = await controller.GetClientProfile(client.UserId, userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        ClientProfileHttpResponse response = Assert.IsType<ClientProfileHttpResponse>(ok.Value);
        Assert.Equal(new GetClientProfileQuery(userId, client.UserId), Assert.IsType<GetClientProfileQuery>(sentRequest));
        AttentionSignalHttpResponse signal = Assert.Single(response.Signals);
        Assert.NotNull(response.TaskPreview);
        Assert.Equal("Pending", Assert.Single(response.TaskPreview).Title);
        Assert.Equal("Reply", response.LatestReply?.LastClientReplyText);
        Assert.True(response.LatestReply?.HasUnreadReplies);
        Assert.Multiple(
            () => Assert.Equal(client.UserId, response.Client.UserId),
            () => Assert.Equal(client.InvitationId, response.Client.InvitationId),
            () => Assert.Equal(client.Permissions.ShareGoals, response.Client.Permissions.ShareGoals),
            () => Assert.Equal("Asia/Tokyo", response.TimeZoneId),
            () => Assert.Equal(today, response.CalendarToday),
            () => Assert.Equal(client.UserId, signal.ClientUserId),
            () => Assert.Equal(12, response.OpenTaskCount),
            () => Assert.Equal(75, response.CompletedTaskCount));
    }

    [Fact]
    public async Task DisconnectClient_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();

        var invitationId = Guid.NewGuid();
        IActionResult result = await controller.DisconnectClient(clientUserId, userId, invitationId);

        Assert.IsType<NoContentResult>(result);
        DisconnectDietologistCommand command = Assert.IsType<DisconnectDietologistCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(invitationId, command.ExpectedInvitationId);
        Assert.Equal(clientUserId, command.ClientUserId);
    }

    [Fact]
    public async Task GetClientDashboard_SendsQueryAndReturnsDashboard() {
        DateTime date = new(2026, 6, 14, 0, 0, 0, DateTimeKind.Utc);
        DashboardSnapshotModel model = CreateDashboardSnapshot(date);
        IRequest<Result<DashboardSnapshotModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(model), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var query = new GetClientDashboardHttpQuery(date, Page: 2, Limit: 20, Locale: "ru", TrendDays: 14);

        IActionResult result = await controller.GetClientDashboard(clientUserId, userId, query);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        DashboardSnapshotHttpResponse response = Assert.IsType<DashboardSnapshotHttpResponse>(ok.Value);
        Assert.Equal(date, response.Date);
        GetDietologistClientDashboardQuery sentQuery = Assert.IsType<GetDietologistClientDashboardQuery>(sentRequest);
        Assert.Equal(userId, sentQuery.UserId);
        Assert.Equal(clientUserId, sentQuery.ClientUserId);
        Assert.Equal(date, sentQuery.Date);
        Assert.Equal(2, sentQuery.Page);
    }

    [Fact]
    public async Task GetClientGoals_SendsQueryAndReturnsOnlyGoals() {
        ClientGoalsModel model = CreateGoals();
        IRequest<Result<ClientGoalsModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(model), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();

        IActionResult result = await controller.GetClientGoals(clientUserId, userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        ClientGoalsHttpResponse response = Assert.IsType<ClientGoalsHttpResponse>(ok.Value);
        Assert.Equal(model.Id, response.Id);
        Assert.Equal(model.HydrationGoal, response.HydrationGoal);
        Assert.Equal(model.StepGoal, response.StepGoal);
        GetClientGoalsQuery query = Assert.IsType<GetClientGoalsQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(clientUserId, query.ClientUserId);
    }

    [Fact]
    public async Task GetRecommendationsForClient_SendsQueryAndReturnsRecommendations() {
        RecommendationModel recommendation = CreateRecommendation() with {
            LastClientReplyText = "Question",
            LastClientReplyAtUtc = DateTime.UtcNow,
            HasUnreadReplies = true,
            LinkedMealId = Guid.NewGuid(),
            LinkedMealDate = new DateOnly(2026, 7, 26),
        };
        IRequest<Result<IReadOnlyList<RecommendationModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<RecommendationModel>>([recommendation]), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();

        IActionResult result = await controller.GetRecommendationsForClient(clientUserId, userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        List<RecommendationHttpResponse> response = Assert.IsType<List<RecommendationHttpResponse>>(ok.Value);
        RecommendationHttpResponse item = Assert.Single(response);
        Assert.Multiple(
            () => Assert.Equal(recommendation.Id, item.Id),
            () => Assert.Equal(recommendation.LastClientReplyText, item.LastClientReplyText),
            () => Assert.Equal(recommendation.LastClientReplyAtUtc, item.LastClientReplyAtUtc),
            () => Assert.True(item.HasUnreadReplies),
            () => Assert.Equal(recommendation.LinkedMealId, item.LinkedMealId),
            () => Assert.Equal(recommendation.LinkedMealDate, item.LinkedMealDate));
        GetRecommendationsForClientQuery query = Assert.IsType<GetRecommendationsForClientQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(clientUserId, query.ClientUserId);
        Assert.Equal(1, query.Page);
        Assert.Equal(50, query.Limit);
    }

    [Fact]
    public async Task GetRecommendationsForClient_WithPaging_ForwardsPageAndLimit() {
        IRequest<Result<IReadOnlyList<RecommendationModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<RecommendationModel>>([]), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();

        var recommendationId = Guid.NewGuid();
        await controller.GetRecommendationsForClient(clientUserId, userId, new GetRecommendationsHttpQuery(Page: 2, Limit: 10), recommendationId);

        GetRecommendationsForClientQuery query = Assert.IsType<GetRecommendationsForClientQuery>(sentRequest);
        Assert.Equal(recommendationId, query.RecommendationId);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(clientUserId, query.ClientUserId);
        Assert.Equal(2, query.Page);
        Assert.Equal(10, query.Limit);
    }

    [Fact]
    public async Task CreateRecommendation_SendsCommandAndReturnsCreatedResponse() {
        RecommendationModel recommendation = CreateRecommendation();
        IRequest<Result<RecommendationModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(recommendation), request => sentRequest = request);
        DietologistClientsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var request = new CreateRecommendationHttpRequest("Eat more fiber", Guid.NewGuid());

        IActionResult result = await controller.CreateRecommendation(clientUserId, userId, request);

        CreatedResult created = Assert.IsType<CreatedResult>(result);
        RecommendationHttpResponse response = Assert.IsType<RecommendationHttpResponse>(created.Value);
        Assert.Equal(recommendation.Id, response.Id);
        Assert.Equal(StatusCodes.Status201Created, created.StatusCode);
        Assert.Null(created.Location);
        CreateRecommendationCommand command = Assert.IsType<CreateRecommendationCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(clientUserId, command.ClientUserId);
        Assert.Equal("Eat more fiber", command.Text);
        Assert.Equal(request.MealId, command.MealId);
    }

    private static DietologistClientsController CreateController(ISender sender) =>
        new(sender, TimeProvider.System) {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext(),
            },
        };

    private static ClientSummaryModel CreateClient() =>
        new(
            Guid.NewGuid(),
            "client@example.com",
            "Client",
            "User",
            "https://cdn.example/profile.png",
            new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc),
            "Female",
            170,
            "Moderate",
            CreatePermissions(),
            DateTime.UtcNow.AddDays(-5), Guid.NewGuid());

    private static RecommendationModel CreateRecommendation() =>
        new(Guid.NewGuid(), Guid.NewGuid(), "Dana", "Doc", "Eat more fiber", IsRead: false, DateTime.UtcNow, ReadAtUtc: null);

    private static DashboardSnapshotModel CreateDashboardSnapshot(DateTime date) =>
        new(
            date,
            date.AddDays(1).AddTicks(-1),
            DailyGoal: 2100,
            WeeklyCalorieGoal: 14700,
            new DashboardStatisticsModel(
                TotalCalories: 1800,
                AverageProteins: 120,
                AverageFats: 65,
                AverageCarbs: 180,
                AverageFiber: 25,
                ProteinGoal: 130,
                FatGoal: 70,
                CarbGoal: 200,
                FiberGoal: 30),
            [new DailyCaloriesModel(date, 1800)],
            new DashboardWeightModel(Latest: null, Previous: null, DesiredWeightKg: null),
            new DashboardWaistModel(Latest: null, Previous: null, DesiredWaistCm: null),
            new DashboardMealsModel([], Total: 0),
            Advice: new DailyAdviceModel(Guid.NewGuid(), "ru", "Advice", "tag", 1));

    private static ClientGoalsModel CreateGoals() =>
        new(
            Guid.NewGuid(),
            DailyCalorieTarget: 2100,
            ProteinTarget: 120,
            FatTarget: 60,
            CarbTarget: 220,
            FiberTarget: 30,
            WaterGoal: 2,
            HydrationGoal: 2,
            DesiredWeightKg: 65,
            DesiredWaistCm: 80,
            StepGoal: 8000);

    private static DietologistPermissionsModel CreatePermissions() =>
        new(
            ShareMeals: true,
            ShareStatistics: false,
            ShareWeight: true,
            ShareWaist: false,
            ShareGoals: true,
            ShareHydration: false,
            ShareProfile: true,
            ShareFasting: false);
}
