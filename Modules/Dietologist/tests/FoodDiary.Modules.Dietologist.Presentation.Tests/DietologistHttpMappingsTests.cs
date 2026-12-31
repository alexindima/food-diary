using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;
using FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Commands.DisconnectDietologist;
using FoodDiary.Modules.Dietologist.Application.Commands.InviteDietologist;
using FoodDiary.Modules.Dietologist.Application.Commands.MarkRecommendationRead;
using FoodDiary.Modules.Dietologist.Application.Commands.UpdateDietologistPermissions;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientGoals;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationByToken;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationsForClient;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Contracts.Responses;
using FoodDiary.Modules.Dietologist.Presentation.Responses;

namespace FoodDiary.Modules.Dietologist.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class DietologistHttpMappingsTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void ProfileRelationship_MapsAllFields(bool accepted) {
        DateTime now = new(2030, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var model = new ProfileDietologistRelationshipModel(
            Guid.NewGuid(), accepted ? "Accepted" : "Pending", "diet@example.com", "First", "Last", accepted ? Guid.NewGuid() : null,
            new(ShareMeals: true, ShareStatistics: false, ShareWeight: true, ShareWaist: false, ShareGoals: true, ShareHydration: false, ShareProfile: true, ShareFasting: false), now, now.AddDays(2), accepted ? now.AddDays(1) : null);

        Assert.Equal(new DietologistRelationshipHttpResponse(model.InvitationId, model.Status, model.Email, model.FirstName, model.LastName,
            model.DietologistUserId, new(ShareMeals: true, ShareStatistics: false, ShareWeight: true, ShareWaist: false, ShareGoals: true, ShareHydration: false, ShareProfile: true, ShareFasting: false), model.CreatedAtUtc, model.ExpiresAtUtc, model.AcceptedAtUtc), model.ToHttpResponse());
    }
    [Fact]
    public void InviteDietologistRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var request = new InviteDietologistHttpRequest(
            "diet@example.com",
            new DietologistPermissionsHttpRequest(ShareMeals: true, ShareStatistics: false, ShareWeight: true, ShareWaist: false, ShareGoals: true, ShareHydration: false, ShareProfile: true, ShareFasting: false));

        InviteDietologistCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal("diet@example.com", command.DietologistEmail),
            () => Assert.True(command.Permissions.ShareMeals),
            () => Assert.False(command.Permissions.ShareStatistics),
            () => Assert.True(command.Permissions.ShareWeight),
            () => Assert.False(command.Permissions.ShareWaist),
            () => Assert.True(command.Permissions.ShareGoals),
            () => Assert.False(command.Permissions.ShareHydration),
            () => Assert.True(command.Permissions.ShareProfile),
            () => Assert.False(command.Permissions.ShareFasting));
    }

    [Fact]
    public void AcceptInvitationRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var invitationId = Guid.NewGuid();
        var request = new AcceptInvitationHttpRequest(invitationId, "token-value");

        AcceptInvitationCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(invitationId, command.InvitationId),
            () => Assert.Equal("token-value", command.Token),
            () => Assert.Equal(userId, command.UserId));
    }

    [Fact]
    public void CreateRecommendationRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var request = new CreateRecommendationHttpRequest("Eat more protein");

        CreateRecommendationCommand command = request.ToCommand(userId, clientUserId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(clientUserId, command.ClientUserId),
            () => Assert.Equal("Eat more protein", command.Text));
    }

    [Fact]
    public void GetDietologistClientDashboardQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 1);
        var httpQuery = new GetClientDashboardHttpQuery(date, Page: 2, Limit: 20, Locale: "ru", TrendDays: 14);

        GetDietologistClientDashboardQuery query = httpQuery.ToClientDashboardQuery(userId, clientUserId, TodayUtc);

        Assert.False(query.ComparePrevious);
        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(clientUserId, query.ClientUserId),
            () => Assert.Equal(date, query.Date),
            () => Assert.Equal(2, query.Page),
            () => Assert.Equal(20, query.PageSize),
            () => Assert.Equal("ru", query.Locale),
            () => Assert.Equal(14, query.TrendDays));
    }

    [Fact]
    public void GetDietologistClientDashboardQuery_UsesDateRangeWhenProvided() {
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 1);
        var dateFrom = new DateTime(2026, 4, 2);
        var dateTo = new DateTime(2026, 4, 7);
        var httpQuery = new GetClientDashboardHttpQuery(
            date,
            DateFrom: dateFrom,
            DateTo: dateTo,
            Page: 1,
            Limit: 10,
            Locale: "en",
            TrendDays: 7,
            ComparePrevious: true);

        GetDietologistClientDashboardQuery query = httpQuery.ToClientDashboardQuery(userId, clientUserId, TodayUtc);

        Assert.Equal(dateFrom, query.Date);
        Assert.Equal(dateTo, query.DateTo);
        Assert.True(query.ComparePrevious);
    }

    [Fact]
    public void DietologistIds_ToQueriesAndCommands_MapIds() {
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var invitationId = Guid.NewGuid();
        var recommendationId = Guid.NewGuid();

        Assert.Multiple(
            () => Assert.Equal(userId, userId.ToMyDietologistQuery().UserId),
            () => Assert.Equal(userId, userId.ToMyDietologistRelationshipQuery().UserId),
            () => Assert.Equal(userId, userId.ToMyClientsQuery().UserId),
            () => Assert.Equal(userId, userId.ToMyRecommendationsQuery().UserId));

        GetInvitationByTokenQuery invitationQuery = invitationId.ToInvitationQuery(userId);
        Assert.Equal(userId, invitationQuery.UserId);
        Assert.Equal(invitationId, invitationQuery.InvitationId);

        GetInvitationForCurrentUserQuery currentInvitationQuery = invitationId.ToCurrentUserInvitationQuery(userId);
        Assert.Equal(userId, currentInvitationQuery.UserId);
        Assert.Equal(invitationId, currentInvitationQuery.InvitationId);

        GetClientGoalsQuery goalsQuery = clientUserId.ToClientGoalsQuery(userId);
        Assert.Equal(userId, goalsQuery.UserId);
        Assert.Equal(clientUserId, goalsQuery.ClientUserId);

        GetRecommendationsForClientQuery recommendationsQuery = clientUserId.ToRecommendationsForClientQuery(userId);
        Assert.Equal(userId, recommendationsQuery.UserId);
        Assert.Equal(clientUserId, recommendationsQuery.ClientUserId);

        MarkRecommendationReadCommand markRead = recommendationId.ToMarkReadCommand(userId);
        Assert.Equal(userId, markRead.UserId);
        Assert.Equal(recommendationId, markRead.RecommendationId);

        AcceptInvitationForCurrentUserCommand acceptCurrent = invitationId.ToCurrentUserAcceptCommand(userId);
        Assert.Equal(userId, acceptCurrent.UserId);
        Assert.Equal(invitationId, acceptCurrent.InvitationId);

        DeclineInvitationForCurrentUserCommand declineCurrent = invitationId.ToCurrentUserDeclineCommand(userId);
        Assert.Equal(userId, declineCurrent.UserId);
        Assert.Equal(invitationId, declineCurrent.InvitationId);
    }

    [Fact]
    public void GetDietologistClientDashboardQuery_WhenDateIsMissing_UsesProvidedToday() {
        var userId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var httpQuery = new GetClientDashboardHttpQuery();

        GetDietologistClientDashboardQuery query = httpQuery.ToClientDashboardQuery(userId, clientUserId, TodayUtc);

        Assert.Equal(TodayUtc.Date, query.Date);
        Assert.Null(query.DateTo);
    }

    [Fact]
    public void DietologistRequests_ToCommands_MapAllFields() {
        var userId = Guid.NewGuid();
        var invitationId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var permissions = new DietologistPermissionsHttpRequest(
            ShareMeals: false,
            ShareStatistics: true,
            ShareWeight: false,
            ShareWaist: true,
            ShareGoals: false,
            ShareHydration: true,
            ShareProfile: false,
            ShareFasting: true);

        DeclineInvitationCommand decline = new DeclineInvitationHttpRequest(invitationId, "decline-token").ToCommand(userId);
        UpdateDietologistPermissionsCommand updatePermissions = new UpdateDietologistPermissionsHttpRequest(permissions, new DietologistPermissionsHttpRequest()).ToCommand(userId, invitationId);
        DisconnectDietologistCommand disconnect = new DisconnectClientHttpRequest(clientUserId).ToCommand(userId, invitationId);

        Assert.Multiple(
            () => Assert.Equal(invitationId, decline.InvitationId),
            () => Assert.Equal("decline-token", decline.Token),
            () => Assert.Equal(userId, decline.UserId),
            () => Assert.Equal(userId, updatePermissions.UserId),
            () => Assert.True(updatePermissions.Permissions.ShareStatistics),
            () => Assert.True(updatePermissions.Permissions.ShareWaist),
            () => Assert.True(updatePermissions.Permissions.ShareHydration),
            () => Assert.True(updatePermissions.Permissions.ShareFasting),
            () => Assert.Equal(userId, disconnect.UserId),
            () => Assert.Equal(clientUserId, disconnect.ClientUserId));
    }

    [Fact]
    public void DietologistInvitationForCurrentUserModel_ToHttpResponse_MapsAllFields() {
        var invitationId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        DateTime createdAtUtc = DateTime.UtcNow.AddDays(-1);
        DateTime expiresAtUtc = DateTime.UtcNow.AddDays(5);
        var model = new DietologistInvitationForCurrentUserModel(
            invitationId,
            clientUserId,
            "client@example.com",
            "Client",
            "User",
            "Pending",
            createdAtUtc,
            expiresAtUtc);

        DietologistInvitationForCurrentUserHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(invitationId, response.InvitationId),
            () => Assert.Equal(clientUserId, response.ClientUserId),
            () => Assert.Equal("client@example.com", response.ClientEmail),
            () => Assert.Equal("Client", response.ClientFirstName),
            () => Assert.Equal("User", response.ClientLastName),
            () => Assert.Equal("Pending", response.Status),
            () => Assert.Equal(createdAtUtc, response.CreatedAtUtc),
            () => Assert.Equal(expiresAtUtc, response.ExpiresAtUtc));
    }

    private static readonly DateTime TodayUtc = new(2026, 4, 10, 13, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void DietologistResponseMappings_MapRelationshipInfoClientInvitationRecommendation() {
        var invitationId = Guid.NewGuid();
        var dietologistUserId = Guid.NewGuid();
        var clientUserId = Guid.NewGuid();
        var recommendationId = Guid.NewGuid();
        DateTime createdAtUtc = DateTime.UtcNow.AddDays(-2);
        DateTime acceptedAtUtc = DateTime.UtcNow.AddDays(-1);
        DateTime expiresAtUtc = DateTime.UtcNow.AddDays(5);
        var permissions = new DietologistPermissionsModel(
            ShareMeals: true,
            ShareStatistics: false,
            ShareWeight: true,
            ShareWaist: false,
            ShareGoals: true,
            ShareHydration: false,
            ShareProfile: true,
            ShareFasting: false);

        DietologistRelationshipHttpResponse relationship = new DietologistRelationshipModel(
            invitationId,
            Status: "Accepted",
            Email: "diet@example.com",
            FirstName: "Dana",
            LastName: "Doc",
            dietologistUserId,
            permissions,
            createdAtUtc,
            expiresAtUtc,
            acceptedAtUtc).ToHttpResponse();
        DietologistInfoHttpResponse info = new DietologistInfoModel(
            invitationId,
            dietologistUserId,
            "diet@example.com",
            "Dana",
            "Doc",
            permissions,
            acceptedAtUtc).ToHttpResponse();
        ClientSummaryHttpResponse client = new ClientSummaryModel(
            clientUserId,
            "client@example.com",
            "Client",
            "User",
            "https://cdn.example/profile.png",
            new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc),
            "Female",
            170,
            "Moderate",
            permissions,
            acceptedAtUtc, invitationId).ToHttpResponse();
        InvitationHttpResponse invitation = new InvitationModel(
            invitationId,
            "client@example.com",
            "Client",
            "User",
            "Pending",
            createdAtUtc,
            expiresAtUtc).ToHttpResponse();
        RecommendationHttpResponse recommendation = new RecommendationModel(
            recommendationId,
            dietologistUserId,
            "Dana",
            "Doc",
            "Eat more fiber",
            IsRead: true,
            createdAtUtc,
            acceptedAtUtc).ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(invitationId, relationship.InvitationId),
            () => Assert.True(relationship.Permissions.ShareMeals),
            () => Assert.Equal(dietologistUserId, info.DietologistUserId),
            () => Assert.Equal(clientUserId, client.UserId),
            () => Assert.Equal("Pending", invitation.Status),
            () => Assert.Equal(recommendationId, recommendation.Id),
            () => Assert.Equal("Eat more fiber", recommendation.Text),
            () => Assert.True(recommendation.IsRead));
    }
}
