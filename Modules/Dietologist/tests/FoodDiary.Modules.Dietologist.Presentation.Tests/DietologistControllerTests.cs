using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Commands.InviteDietologist;
using FoodDiary.Modules.Dietologist.Application.Commands.RevokeInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.UpdateDietologistPermissions;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologistRelationship;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Presentation.Controllers;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Contracts.Responses;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Dietologist.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class DietologistControllerTests {
    [Fact]
    public async Task Invite_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var request = new InviteDietologistHttpRequest("diet@example.com", CreatePermissionsRequest());

        IActionResult result = await controller.Invite(userId, request);

        Assert.IsType<NoContentResult>(result);
        InviteDietologistCommand command = Assert.IsType<InviteDietologistCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal("diet@example.com", command.DietologistEmail);
    }

    [Fact]
    public async Task RevokeOrDisconnect_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        var invitationId = Guid.NewGuid();
        IActionResult result = await controller.RevokeOrDisconnect(userId, invitationId);

        Assert.IsType<NoContentResult>(result);
        RevokeInvitationCommand command = Assert.IsType<RevokeInvitationCommand>(sentRequest);
        Assert.Equal(invitationId, command.ExpectedInvitationId);
        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public async Task UpdatePermissions_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var permissions = new DietologistPermissionsHttpRequest(
            ShareMeals: true,
            ShareStatistics: false,
            ShareWeight: true,
            ShareWaist: false,
            ShareGoals: true,
            ShareHydration: false,
            ShareProfile: true,
            ShareFasting: false);
        var invitationId = Guid.NewGuid();
        var request = new UpdateDietologistPermissionsHttpRequest(permissions, new DietologistPermissionsHttpRequest());

        IActionResult result = await controller.UpdatePermissions(userId, request, invitationId);

        Assert.IsType<NoContentResult>(result);
        UpdateDietologistPermissionsCommand command = Assert.IsType<UpdateDietologistPermissionsCommand>(sentRequest);
        Assert.Equal(invitationId, command.ExpectedInvitationId);
        Assert.True(command.ExpectedPermissions.ShareStatistics);
        Assert.Equal(userId, command.UserId);
        Assert.True(command.Permissions.ShareMeals);
        Assert.False(command.Permissions.ShareStatistics);
    }

    [Fact]
    public async Task GetMyDietologist_SendsQueryAndReturnsNullableResponse() {
        var invitationId = Guid.NewGuid();
        var dietologistUserId = Guid.NewGuid();
        DateTime acceptedAtUtc = DateTime.UtcNow.AddDays(-1);
        var model = new DietologistInfoModel(
            invitationId,
            dietologistUserId,
            "diet@example.com",
            "Dana",
            "Doc",
            CreatePermissions(),
            acceptedAtUtc);
        IRequest<Result<DietologistInfoModel?>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<DietologistInfoModel?>(model), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetMyDietologist(userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        DietologistInfoHttpResponse response = Assert.IsType<DietologistInfoHttpResponse>(ok.Value);
        Assert.Equal(invitationId, response.InvitationId);
        Assert.Equal(dietologistUserId, response.DietologistUserId);
        GetMyDietologistQuery query = Assert.IsType<GetMyDietologistQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public async Task GetMyDietologist_WhenMissing_ReturnsNoContent() {
        IRequest<Result<DietologistInfoModel?>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<DietologistInfoModel?>(value: null), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetMyDietologist(userId);

        Assert.IsType<NoContentResult>(result);
        GetMyDietologistQuery query = Assert.IsType<GetMyDietologistQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public async Task GetRelationship_SendsQueryAndReturnsRelationship() {
        var invitationId = Guid.NewGuid();
        var dietologistUserId = Guid.NewGuid();
        DateTime createdAtUtc = DateTime.UtcNow.AddDays(-2);
        DateTime expiresAtUtc = DateTime.UtcNow.AddDays(5);
        DateTime acceptedAtUtc = DateTime.UtcNow.AddDays(-1);
        var model = new DietologistRelationshipModel(
            invitationId,
            Status: "Accepted",
            Email: "diet@example.com",
            FirstName: "Dana",
            LastName: "Doc",
            dietologistUserId,
            CreatePermissions(),
            createdAtUtc,
            expiresAtUtc,
            acceptedAtUtc);
        IRequest<Result<DietologistRelationshipModel?>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<DietologistRelationshipModel?>(model), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetRelationship(userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        DietologistRelationshipHttpResponse response = Assert.IsType<DietologistRelationshipHttpResponse>(ok.Value);
        Assert.Equal(invitationId, response.InvitationId);
        Assert.Equal("Accepted", response.Status);
        GetMyDietologistRelationshipQuery query = Assert.IsType<GetMyDietologistRelationshipQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public async Task GetRelationship_WhenMissing_ReturnsNoContent() {
        IRequest<Result<DietologistRelationshipModel?>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<DietologistRelationshipModel?>(value: null), request => sentRequest = request);
        DietologistController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetRelationship(userId);

        Assert.IsType<NoContentResult>(result);
        GetMyDietologistRelationshipQuery query = Assert.IsType<GetMyDietologistRelationshipQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    private static DietologistController CreateController(ISender sender) =>
        new(sender) {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext(),
            },
        };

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

    private static DietologistPermissionsHttpRequest CreatePermissionsRequest() =>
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
