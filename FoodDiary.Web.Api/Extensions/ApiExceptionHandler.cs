using System.Data.Common;
using System.Diagnostics.CodeAnalysis;
using FoodDiary.Modules.Admin.Presentation.Extensions;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Web.Api.Extensions;

[ExcludeFromCodeCoverage]
public sealed class ApiExceptionHandler(
    ILogger<ApiExceptionHandler> logger) : IExceptionHandler {
    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken) {
        switch (exception) {
            case OperationCanceledException when httpContext.RequestAborted.IsCancellationRequested:
                return HandleClientCancellation(httpContext);
            case BadHttpRequestException { StatusCode: StatusCodes.Status413PayloadTooLarge }: {
                    httpContext.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;

                    var payloadTooLargeResponse = new ApiErrorHttpResponse(
                        "Request.PayloadTooLarge",
                        "The request payload is too large.",
                        httpContext.TraceIdentifier);

                    await httpContext.Response.WriteAsJsonAsync(payloadTooLargeResponse, cancellationToken);
                    return true;
                }
            case CurrentUserUnavailableException: {
                    httpContext.Response.StatusCode = StatusCodes.Status401Unauthorized;

                    var unauthorizedResponse = new ApiErrorHttpResponse(
                        "Authentication.Unauthorized",
                        "Authentication is required.",
                        httpContext.TraceIdentifier);

                    await httpContext.Response.WriteAsJsonAsync(unauthorizedResponse, cancellationToken);
                    return true;
                }
            // The diary insert guard rechecks account state under a row lock, including for a first write.
            case DbUpdateException { InnerException: DbException { SqlState: "FD001" } }:
            // A concurrent deletion invalidated a validated meal or image reference.
            case DbUpdateException {
                InnerException: PostgresException {
                    SqlState: PostgresErrorCodes.ForeignKeyViolation,
                    ConstraintName: "FK_RecipePublicationImages_ActiveAsset" or "FK_Recommendations_Meals_LinkedMealId",
                },
            }:
            case DbUpdateConcurrencyException:
                return await HandleConcurrencyAsync(httpContext, exception, cancellationToken);
        }

        RequestObservabilityMiddleware.ReportHandledException(httpContext, exception);
        logger.LogError(exception, "Unhandled exception while processing request {Method} {Path}.",
            httpContext.Request.Method,
            TelemetryPrivacyProcessor.ResolveRouteLabel(httpContext));

        httpContext.Response.StatusCode = StatusCodes.Status500InternalServerError;

        var response = new ApiErrorHttpResponse(
            "Server.Unexpected",
            "An unexpected error occurred.",
            httpContext.TraceIdentifier);

        await httpContext.Response.WriteAsJsonAsync(response, cancellationToken);
        return true;
    }

    private async ValueTask<bool> HandleConcurrencyAsync(HttpContext context, Exception exception, CancellationToken cancellationToken) {
        logger.LogWarning(exception, "Concurrency conflict while processing request {Method} {Path}.",
            context.Request.Method,
            TelemetryPrivacyProcessor.ResolveRouteLabel(context));

        if (HttpMethods.IsPost(context.Request.Method) &&
            context.Features.Get<IExceptionHandlerFeature>()?.Endpoint?.Metadata
                .GetMetadata<AdminMcpConfirmationEndpoints.ConfirmationForm>() is not null) {
            await AdminMcpConfirmationEndpoints.ConcurrentChange(context).ExecuteAsync(context);
            return true;
        }

        context.Response.StatusCode = StatusCodes.Status409Conflict;
        var conflictResponse = new ApiErrorHttpResponse(
            "Concurrency.Conflict",
            "The resource was modified by another request. Please retry.",
            context.TraceIdentifier);
        await context.Response.WriteAsJsonAsync(conflictResponse, cancellationToken);
        return true;
    }

    private bool HandleClientCancellation(HttpContext httpContext) {
        if (!httpContext.Response.HasStarted) {
            httpContext.Response.StatusCode = StatusCodes.Status499ClientClosedRequest;
        }

        logger.LogDebug(
            "Request {Method} {Path} was cancelled by the client.",
            httpContext.Request.Method,
            TelemetryPrivacyProcessor.ResolveRouteLabel(httpContext));
        return true;
    }

}
