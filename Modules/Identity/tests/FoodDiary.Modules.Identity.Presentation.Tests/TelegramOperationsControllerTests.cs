using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Modules.Identity.Presentation.Security;
using System.Reflection;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RegisterTelegramOperation;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.ListReadyTelegramOperations;
using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Identity.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class TelegramOperationsControllerTests {
    [Fact]
    public async Task ListReady_PreservesEveryOperationIdentityAndTheOwnerOrdering() {
        IReadOnlyList<TelegramOperationId> ids = [TelegramOperationId.New(), TelegramOperationId.New()];
        IRequest<Result<TelegramReadyOperations>>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success(new TelegramReadyOperations(ids, IsIdle: false)), request => sent = request);
        var controller = new TelegramOperationsController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        IActionResult result = await controller.ListReady();

        Assert.IsType<ListReadyTelegramOperationsQuery>(sent);
        OkObjectResult response = Assert.IsType<OkObjectResult>(result);
        Guid[] body = Assert.IsType<Guid[]>(response.Value);
        Assert.Equal([ids[0].Value, ids[1].Value], body);
        Assert.False(controller.Response.Headers.ContainsKey("X-FoodDiary-Queue-Idle"));
    }

    [Fact]
    public async Task ListReady_AdvertisesIdleOnlyWhenNoWorkIsPending() {
        ISender sender = SubstituteSender.Create(Result.Success(new TelegramReadyOperations([], IsIdle: true)), _ => { });
        var controller = new TelegramOperationsController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        OkObjectResult response = Assert.IsType<OkObjectResult>(await controller.ListReady());
        Assert.Empty(Assert.IsType<Guid[]>(response.Value));
        Assert.Equal("1", controller.Response.Headers["X-FoodDiary-Queue-Idle"].ToString());
    }

    [Fact]
    public void AllOperations_RequireBotSecretAndDisableResponseCaching() {
        Assert.NotNull(typeof(TelegramOperationsController).GetCustomAttribute<RequireTelegramBotSecretAttribute>());
        ResponseCacheAttribute? cache = typeof(TelegramOperationsController).GetCustomAttribute<ResponseCacheAttribute>();
        Assert.NotNull(cache);
        Assert.True(cache.NoStore);
    }

    [Fact]
    public async Task Register_UsesServerOwnedBotIdentityAndReturnsOperationId() {
        IRequest<Result<TelegramOperationId>>? sent = null;
        var operationId = TelegramOperationId.New();
        ISender sender = SubstituteSender.Create(Result.Success(operationId), request => sent = request);
        var controller = new TelegramOperationsController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };

        IActionResult result = await controller.Register(new RegisterTelegramOperationHttpRequest(77, 123, "payload"));

        RegisterTelegramOperationCommand command = Assert.IsType<RegisterTelegramOperationCommand>(sent);
        Assert.Equal(77, command.UpdateId);
        Assert.Equal(123, command.TelegramUserId);
        OkObjectResult response = Assert.IsType<OkObjectResult>(result);
        Assert.Equal(operationId.Value, Assert.IsType<TelegramOperationRegisteredHttpResponse>(response.Value).OperationId);
    }
}
