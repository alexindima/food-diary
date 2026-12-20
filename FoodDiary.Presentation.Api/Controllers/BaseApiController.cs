using Asp.Versioning;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Results;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Presentation.Api.Controllers;

[ApiVersion("1.0")]
public abstract class BaseApiController(ISender mediator) : ControllerBase {
    protected Task Send(IRequest request) {
        EnsureReplayContract(request);
        return mediator.Send(request, HttpContext.RequestAborted);
    }

    private Task<TResponse> Send<TResponse>(IRequest<TResponse> request) {
        EnsureReplayContract(request);
        return mediator.Send(request, HttpContext.RequestAborted);
    }

    private void EnsureReplayContract(object request) {
        if (IdempotencyRequestContext.IsReplayOnly(HttpContext)
            && request is not (IReplayableCommand { Operation.ReplayOnly: true } and IUserRequest)) {
            throw new InvalidOperationException("A busy idempotency lease only permits a committed replay for its authenticated owner.");
        }
    }

    protected async Task<IActionResult> HandleOk<TResponse, THttpResponse>(
        IRequest<Result<TResponse>> request,
        Func<TResponse, THttpResponse> map) {
        Result<TResponse> result = await Send(request);
        return result.ToOkActionResult(this, map);
    }

    // Some committed outcomes, such as a recorded failed attempt, are HTTP errors.
    protected async Task<IActionResult> HandleOutcome<TOutcome, THttpResponse>(
        IRequest<Result<TOutcome>> request,
        Func<TOutcome, Result<THttpResponse>> map) {
        Result<TOutcome> result = await Send(request);
        return result.IsSuccess ? map(result.Value).ToOkActionResult(this) : result.ToOkActionResult(this);
    }

    protected async Task<IActionResult> HandleOptional<TResponse, THttpResponse>(
        IRequest<Result<TResponse>> request,
        Func<TResponse, THttpResponse?> map)
        where THttpResponse : class {
        Result<TResponse> result = await Send(request);
        return result.ToOptionalActionResult(this, map);
    }

    protected async Task<IActionResult> HandleCreated<TResponse, THttpResponse>(
        IRequest<Result<TResponse>> request,
        string actionName,
        Func<TResponse, object?> routeValues,
        Func<TResponse, THttpResponse> map) {
        Result<TResponse> result = await Send(request);
        return result.ToCreatedAtActionResult(this, actionName, routeValues, map);
    }

    protected async Task<IActionResult> HandleCreated<TResponse, THttpResponse>(
        IRequest<Result<TResponse>> request,
        Func<TResponse, THttpResponse> map) {
        Result<TResponse> result = await Send(request);
        return result.ToCreatedResult(this, map);
    }

    protected async Task<IActionResult> HandleAccepted<TResponse, THttpResponse>(
        IRequest<Result<TResponse>> request,
        Func<TResponse, THttpResponse> map) {
        Result<TResponse> result = await Send(request);
        return result.ToAcceptedActionResult(this, map);
    }

    protected async Task<IActionResult> HandleNoContent(IRequest<Result> request) {
        Result result = await Send(request);
        return result.ToNoContentActionResult(this);
    }

    protected async Task<IActionResult> HandleNoContent(Task<Result> resultTask) {
        Result result = await resultTask;
        return result.ToNoContentActionResult(this);
    }

    protected async Task<IActionResult> HandleFile(IRequest<Result<FileExportResult>> request) {
        Result<FileExportResult> result = await Send(request);
        return result.ToFileActionResult(this);
    }
}
