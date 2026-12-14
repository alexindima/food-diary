using Microsoft.Extensions.Primitives;
using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using MvcJsonOptions = Microsoft.AspNetCore.Mvc.JsonOptions;

namespace FoodDiary.Presentation.Api.Filters;

public sealed class IdempotencyFilter(
    IIdempotencyStore idempotencyStore,
    ILogger<IdempotencyFilter>? logger = null,
    IOptions<MvcJsonOptions>? mvcJsonOptions = null,
    IOptions<IdempotencyFilterOptions>? idempotencyOptions = null,
    TimeProvider? timeProvider = null) : IAsyncActionFilter {
    private const string IdempotencyKeyHeader = "Idempotency-Key";
    private const int MaximumIdempotencyKeyLength = 128;
    private static readonly JsonSerializerOptions RequestHashJsonOptions = new(JsonSerializerDefaults.Web);
    private readonly TimeProvider _clock = timeProvider ?? TimeProvider.System;
    private readonly ILogger<IdempotencyFilter> _logger = logger ?? NullLogger<IdempotencyFilter>.Instance;
    private readonly IdempotencyFilterOptions _options = ValidateOptions(
        idempotencyOptions?.Value ?? new IdempotencyFilterOptions());
    private readonly JsonSerializerOptions _responseJsonOptions = mvcJsonOptions?.Value.JsonSerializerOptions
        ?? new JsonSerializerOptions(JsonSerializerDefaults.Web);

    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next) {
        EnableIdempotencyAttribute? attribute = context.Filters.OfType<EnableIdempotencyAttribute>().FirstOrDefault();
        if (!HttpMethods.IsPost(context.HttpContext.Request.Method) || attribute is null) {
            await next();
            return;
        }

        StringValues headerValues = context.HttpContext.Request.Headers[IdempotencyKeyHeader];
        if (headerValues.Count > 1) {
            context.Result = CreateInvalidIdempotencyKey(context);
            return;
        }

        string? idempotencyKey = headerValues.Count == 1 ? headerValues[0] : null;

        if (string.IsNullOrWhiteSpace(idempotencyKey)) {
            if (attribute.RequireKey) {
                context.Result = CreateIdempotencyRequired(context);
                return;
            }

            await next();
            return;
        }

        if (!IsValidIdempotencyKey(idempotencyKey)) {
            context.Result = CreateInvalidIdempotencyKey(context);
            return;
        }

        string path = IdempotencyRoute.GetCanonicalPath(context.HttpContext);
        string cacheKey = ComputeCacheKey(context, path, idempotencyKey);
        string requestHash = await ComputeRequestHashAsync(context, path, context.HttpContext.RequestAborted);
        IdempotencyRequestContext.SetRequest(context.HttpContext, cacheKey, requestHash);
        IdempotencyRequestContext.SetRetention(context.HttpContext, _options.ResponseTtl);
        IdempotencyReservation reservation = await idempotencyStore
            .ReserveAsync(
                cacheKey, requestHash,
                _options.ResponseTtl,
                _options.ProcessingTtl,
                context.HttpContext.RequestAborted);

        await ProcessReservationAsync(context, next, attribute, reservation, cacheKey, requestHash);
    }

    private async Task ProcessReservationAsync(ActionExecutingContext context, ActionExecutionDelegate next,
        EnableIdempotencyAttribute attribute, IdempotencyReservation reservation, string cacheKey, string requestHash) {
        switch (reservation) {
            case IdempotencyReservation.Acquired acquired:
                await ExecuteAndFinalizeAsync(context, next, cacheKey, requestHash, acquired.Token);
                break;
            case IdempotencyReservation.Conflict:
                context.Result = CreateIdempotencyConflict(context);
                break;
            case IdempotencyReservation.InProgress when attribute.ReplayCommitted && context.HttpContext.User.Identity?.IsAuthenticated == true:
                // A committed write may have lost cache completion. Do not renew, release, or finalize another owner's lease.
                IdempotencyRequestContext.RequireCommittedReplay(context.HttpContext);
                await next();
                break;
            case IdempotencyReservation.InProgress:
                context.Result = CreateIdempotencyInProgress(context);
                break;
            case IdempotencyReservation.CapacityExceeded:
                context.Result = CreateIdempotencyCapacityExceeded(context);
                break;
            case IdempotencyReservation.Replay replay:
                if (replay.ReplayUntilUtc <= _clock.GetUtcNow() ||
                    (attribute.RequireReplayDeadline && replay.ReplayUntilUtc is null) ||
                    (attribute.ReplayExpiryProperty is { } property && !IsReplayCurrent(replay.Body, property))) {
                    context.Result = new ObjectResult(new ApiErrorHttpResponse(
                        "Idempotency.ResponseExpired",
                        "The original response has expired. Start a new request with a new idempotency key.",
                        context.HttpContext.TraceIdentifier)) {
                        StatusCode = StatusCodes.Status409Conflict,
                    };
                    break;
                }
                context.Result = CreateReplayResult(context, replay);
                break;
            case null:
                throw new InvalidOperationException("An idempotency reservation must have an outcome.");
        }
    }

    [ExcludeFromCodeCoverage]
    private async Task ExecuteAndFinalizeAsync(
        ActionExecutingContext context,
        ActionExecutionDelegate next,
        string cacheKey,
        string requestHash,
        string ownerToken) {
        using var leaseMaintenanceCancellation = new CancellationTokenSource();
        Task<LeaseMaintenanceStatus> leaseMaintenance = MaintainLeaseAsync(
            cacheKey,
            requestHash,
            ownerToken,
            leaseMaintenanceCancellation.Token);
        var actionStopwatch = Stopwatch.StartNew();
        ActionExecutedContext executedContext;
        try {
            executedContext = await next();
        } catch {
            RecordActionDuration(actionStopwatch);
            await StopLeaseMaintenanceAsync(leaseMaintenanceCancellation, leaseMaintenance);
            await TryReleaseReservationAsync(cacheKey, requestHash, ownerToken);
            throw;
        }
        RecordActionDuration(actionStopwatch);

        if (executedContext.Exception is not null ||
            !TrySerializeResult(
                context,
                executedContext.Result,
                out int statusCode,
                out string? body,
                out string? location) ||
            !IsSuccessfulStatusCode(statusCode)) {
            await StopLeaseMaintenanceAsync(leaseMaintenanceCancellation, leaseMaintenance);
            await TryReleaseReservationAsync(cacheKey, requestHash, ownerToken);
            return;
        }

        await FinalizeSuccessfulResultAsync(
            context,
            executedContext,
            cacheKey,
            requestHash,
            ownerToken,
            statusCode,
            body,
            location,
            leaseMaintenanceCancellation,
            leaseMaintenance);
    }

    private async Task FinalizeSuccessfulResultAsync(
        ActionExecutingContext context,
        ActionExecutedContext executedContext,
        string cacheKey,
        string requestHash,
        string ownerToken,
        int statusCode,
        string? body,
        string? location,
        CancellationTokenSource leaseMaintenanceCancellation,
        Task<LeaseMaintenanceStatus> leaseMaintenance) {
        DateTimeOffset? replayUntilUtc = executedContext.Result is ObjectResult { Value: IIdempotencyReplayDeadline response }
            ? response.ReplayUntilUtc ?? _clock.GetUtcNow().Add(_options.ResponseTtl)
            : null;
        if (location is not null) {
            executedContext.Result = NormalizeLocationResult(executedContext.Result, location);
        }

        LeaseMaintenanceStatus maintenanceStatus = await StopLeaseMaintenanceAsync(
            leaseMaintenanceCancellation,
            leaseMaintenance);
        if (maintenanceStatus != LeaseMaintenanceStatus.Stopped ||
            !await TryRenewLeaseForFinalizationAsync(cacheKey, requestHash, ownerToken)) {
            ApplyLeaseLostResult(context, executedContext, "renewal");
            return;
        }

        try {
            using var completionTimeout = new CancellationTokenSource(_options.StoreOperationTimeout);
            bool completed = await idempotencyStore.CompleteAsync(
                cacheKey,
                requestHash,
                ownerToken,
                statusCode,
                body,
                location,
                _options.ResponseTtl,
                replayUntilUtc,
                completionTimeout.Token);
            if (!completed) {
                PresentationApiTelemetry.IdempotencyCompletionCasFailureCounter.Add(1);
                _logger.LogError(
                    "Failed to persist a completed idempotent response because lease ownership was lost");
                ApplyLeaseLostResult(context, executedContext, "completion-cas");
            }
        } catch (Exception exception) {
            _logger.LogError(
                exception,
                "Failed to persist a completed idempotent response; the reservation will remain locked until it expires");
            ApplyLeaseLostResult(context, executedContext, "completion-store");
        }
    }

    private async Task<LeaseMaintenanceStatus> MaintainLeaseAsync(
        string cacheKey,
        string requestHash,
        string ownerToken,
        CancellationToken cancellationToken) {
        TimeSpan delay = _options.LeaseRenewalInterval;
        while (true) {
            try {
                await Task.Delay(delay, _clock, cancellationToken);
                using var renewalTimeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                renewalTimeout.CancelAfter(_options.StoreOperationTimeout);
                bool renewed = await idempotencyStore.RenewAsync(
                    cacheKey,
                    requestHash,
                    ownerToken,
                    _options.ProcessingTtl,
                    renewalTimeout.Token);
                if (!renewed) {
                    PresentationApiTelemetry.IdempotencyLeaseRenewalFailureCounter.Add(
                        1,
                        new KeyValuePair<string, object?>("reason", "ownership-lost"));
                    _logger.LogError("Failed to renew an idempotency lease because ownership was lost");
                    return LeaseMaintenanceStatus.OwnershipLost;
                }

                delay = _options.LeaseRenewalInterval;
            } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
                return LeaseMaintenanceStatus.Stopped;
            } catch (Exception exception) {
                PresentationApiTelemetry.IdempotencyLeaseRenewalFailureCounter.Add(
                    1,
                    new KeyValuePair<string, object?>("reason", "store-error-retrying"));
                _logger.LogWarning(exception, "Failed to renew an idempotency lease; retrying before the current lease expires");
                delay = GetLeaseRenewalRetryDelay();
            }
        }
    }

    private TimeSpan GetLeaseRenewalRetryDelay() =>
        _options.StoreOperationTimeout < _options.LeaseRenewalInterval
            ? _options.StoreOperationTimeout
            : _options.LeaseRenewalInterval;

    private async Task<bool> TryRenewLeaseForFinalizationAsync(
        string cacheKey,
        string requestHash,
        string ownerToken) {
        try {
            using var renewalTimeout = new CancellationTokenSource(_options.StoreOperationTimeout);
            bool renewed = await idempotencyStore.RenewAsync(
                cacheKey,
                requestHash,
                ownerToken,
                _options.ProcessingTtl,
                renewalTimeout.Token);
            if (!renewed) {
                PresentationApiTelemetry.IdempotencyLeaseRenewalFailureCounter.Add(
                    1,
                    new KeyValuePair<string, object?>("reason", "finalization-ownership-lost"));
                _logger.LogError("Failed to renew an idempotency lease before finalization because ownership was lost");
            }

            return renewed;
        } catch (Exception exception) {
            PresentationApiTelemetry.IdempotencyLeaseRenewalFailureCounter.Add(
                1,
                new KeyValuePair<string, object?>("reason", "finalization-store-error"));
            _logger.LogError(exception, "Failed to renew an idempotency lease before finalization");
            return false;
        }
    }

    private static async Task<LeaseMaintenanceStatus> StopLeaseMaintenanceAsync(
        CancellationTokenSource cancellation,
        Task<LeaseMaintenanceStatus> maintenance) {
        await cancellation.CancelAsync();
        return await maintenance;
    }

    private static void RecordActionDuration(Stopwatch stopwatch) {
        stopwatch.Stop();
        PresentationApiTelemetry.IdempotencyActionDuration.Record(stopwatch.Elapsed.TotalMilliseconds);
    }

    private static void ApplyLeaseLostResult(
        ActionExecutingContext context,
        ActionExecutedContext executedContext,
        string stage) {
        PresentationApiTelemetry.IdempotencyLeaseLostCounter.Add(
            1,
            new KeyValuePair<string, object?>("stage", stage));
        executedContext.Result = CreateIdempotencyLeaseLost(context);
    }

    private bool IsReplayCurrent(string? body, string property) {
        if (body is null) {
            return false;
        }
        string field = _responseJsonOptions.PropertyNamingPolicy?.ConvertName(property) ?? property;
        using var document = JsonDocument.Parse(body);
        return document.RootElement.ValueKind == JsonValueKind.Object &&
            document.RootElement.TryGetProperty(field, out JsonElement deadline) &&
            deadline.ValueKind == JsonValueKind.String &&
            deadline.TryGetDateTimeOffset(out DateTimeOffset expiresAt) &&
            expiresAt > _clock.GetUtcNow();
    }

    private static IActionResult CreateReplayResult(ActionExecutingContext context, IdempotencyReservation.Replay replay) {
        int statusCode = replay.StatusCode ?? StatusCodes.Status200OK;
        if (!string.IsNullOrWhiteSpace(replay.Location)) {
            context.HttpContext.Response.Headers.Location = replay.Location;
        }

        return replay.Body is null
            ? new StatusCodeResult(statusCode)
            : new ContentResult {
                Content = replay.Body,
                ContentType = "application/json",
                StatusCode = statusCode,
            };
    }

    private async Task TryReleaseReservationAsync(string cacheKey, string requestHash, string ownerToken) {
        try {
            using var releaseTimeout = new CancellationTokenSource(_options.StoreOperationTimeout);
            await idempotencyStore.ReleaseAsync(
                cacheKey,
                requestHash,
                ownerToken,
                releaseTimeout.Token);
        } catch (Exception exception) {
            _logger.LogWarning(exception, "Failed to release an incomplete idempotency reservation");
        }
    }

    private static bool IsSuccessfulStatusCode(int statusCode) =>
        statusCode is >= StatusCodes.Status200OK and < StatusCodes.Status300MultipleChoices;

    private bool TrySerializeResult(
        ActionExecutingContext context,
        IActionResult? result,
        out int statusCode,
        out string? body,
        out string? location) {
        switch (result) {
            case ObjectResult objectResult:
                statusCode = objectResult.StatusCode ?? StatusCodes.Status200OK;
                body = JsonSerializer.Serialize(objectResult.Value, _responseJsonOptions);
                location = ResolveLocation(context, objectResult);
                return true;
            case StatusCodeResult statusCodeResult:
                statusCode = statusCodeResult.StatusCode;
                body = null;
                location = null;
                return true;
            default:
                statusCode = default;
                body = null;
                location = null;
                return false;
        }
    }

    private static string? ResolveLocation(ActionExecutingContext context, ObjectResult result) =>
        result switch {
            CreatedResult created => created.Location,
            CreatedAtActionResult createdAtAction => ResolveActionLocation(
                context,
                createdAtAction.UrlHelper,
                createdAtAction.ActionName,
                createdAtAction.ControllerName,
                createdAtAction.RouteValues),
            CreatedAtRouteResult createdAtRoute => ResolveRouteLocation(
                context,
                createdAtRoute.UrlHelper,
                createdAtRoute.RouteName,
                createdAtRoute.RouteValues),
            AcceptedResult accepted => accepted.Location,
            AcceptedAtActionResult acceptedAtAction => ResolveActionLocation(
                context,
                acceptedAtAction.UrlHelper,
                acceptedAtAction.ActionName,
                acceptedAtAction.ControllerName,
                acceptedAtAction.RouteValues),
            AcceptedAtRouteResult acceptedAtRoute => ResolveRouteLocation(
                context,
                acceptedAtRoute.UrlHelper,
                acceptedAtRoute.RouteName,
                acceptedAtRoute.RouteValues),
            _ => null,
        };

    private static string? ResolveActionLocation(
        ActionExecutingContext context,
        IUrlHelper? configuredUrlHelper,
        string? actionName,
        string? controllerName,
        object? routeValues) =>
        ResolveUrlHelper(context, configuredUrlHelper).Action(
            actionName,
            controllerName,
            routeValues);

    private static string? ResolveRouteLocation(
        ActionExecutingContext context,
        IUrlHelper? configuredUrlHelper,
        string? routeName,
        object? routeValues) =>
        ResolveUrlHelper(context, configuredUrlHelper).RouteUrl(
            routeName,
            routeValues);

    private static IUrlHelper ResolveUrlHelper(ActionExecutingContext context, IUrlHelper? configuredUrlHelper) =>
        configuredUrlHelper ?? context.HttpContext.RequestServices
            .GetRequiredService<IUrlHelperFactory>()
            .GetUrlHelper(context);

    private static IActionResult? NormalizeLocationResult(IActionResult? result, string location) =>
        result switch {
            CreatedAtActionResult createdAtAction => CopyObjectResultMetadata(
                createdAtAction,
                new CreatedResult(location, createdAtAction.Value)),
            CreatedAtRouteResult createdAtRoute => CopyObjectResultMetadata(
                createdAtRoute,
                new CreatedResult(location, createdAtRoute.Value)),
            AcceptedAtActionResult acceptedAtAction => CopyObjectResultMetadata(
                acceptedAtAction,
                new AcceptedResult(location, acceptedAtAction.Value)),
            AcceptedAtRouteResult acceptedAtRoute => CopyObjectResultMetadata(
                acceptedAtRoute,
                new AcceptedResult(location, acceptedAtRoute.Value)),
            _ => result,
        };

    private static ObjectResult CopyObjectResultMetadata(ObjectResult source, ObjectResult destination) {
        destination.DeclaredType = source.DeclaredType;
        foreach (string contentType in source.ContentTypes) {
            destination.ContentTypes.Add(contentType);
        }

        return destination;
    }

    private static ObjectResult CreateIdempotencyConflict(ActionExecutingContext context) =>
        new(new ApiErrorHttpResponse(
            "Idempotency.Conflict",
            "The idempotency key was already used with a different request.",
            context.HttpContext.TraceIdentifier)) {
            StatusCode = StatusCodes.Status409Conflict,
        };

    private static ObjectResult CreateIdempotencyInProgress(ActionExecutingContext context) =>
        new(new ApiErrorHttpResponse(
            "Idempotency.InProgress",
            "The idempotency key is already being processed.",
            context.HttpContext.TraceIdentifier)) {
            StatusCode = StatusCodes.Status409Conflict,
        };

    private static ObjectResult CreateIdempotencyCapacityExceeded(ActionExecutingContext context) =>
        new(new ApiErrorHttpResponse(
            "Idempotency.CapacityExceeded",
            "The idempotency store is temporarily at capacity. Retry later.",
            context.HttpContext.TraceIdentifier)) {
            StatusCode = StatusCodes.Status503ServiceUnavailable,
        };

    private static ObjectResult CreateIdempotencyLeaseLost(ActionExecutingContext context) =>
        new(new ApiErrorHttpResponse(
            "Idempotency.LeaseLost",
            "The request outcome could not be recorded because its idempotency lease was lost. Verify the outcome before retrying.",
            context.HttpContext.TraceIdentifier)) {
            StatusCode = StatusCodes.Status409Conflict,
        };

    private static ObjectResult CreateIdempotencyRequired(ActionExecutingContext context) =>
        new(new ApiErrorHttpResponse(
            "Idempotency.Required",
            "The Idempotency-Key header is required for this operation.",
            context.HttpContext.TraceIdentifier)) {
            StatusCode = StatusCodes.Status400BadRequest,
        };

    private static ObjectResult CreateInvalidIdempotencyKey(ActionExecutingContext context) =>
        new(new ApiErrorHttpResponse(
            "Idempotency.InvalidKey",
            "The Idempotency-Key header must be 1 to 128 characters using letters, digits, period, underscore, colon, or hyphen.",
            context.HttpContext.TraceIdentifier)) {
            StatusCode = StatusCodes.Status400BadRequest,
        };

    private static bool IsValidIdempotencyKey(string value) {
        if (value.Length > MaximumIdempotencyKeyLength) {
            return false;
        }

        foreach (char character in value) {
            if (!char.IsAsciiLetterOrDigit(character) && character is not ('.' or '_' or ':' or '-')) {
                return false;
            }
        }

        return true;
    }

    private static string ComputeCacheKey(ActionExecutingContext context, string path, string idempotencyKey) {
        string userId = ResolveIdempotencyScope(context.HttpContext);
        byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes($"{userId}\n{path}\n{idempotencyKey}"));
        return Convert.ToHexString(hash);
    }

    private static string ResolveIdempotencyScope(HttpContext context) {
        if (context.User.Identity?.IsAuthenticated != true) {
            return "anonymous";
        }

        Guid userId = context.User.GetUserGuid() ?? throw new CurrentUserUnavailableException();
        return userId.ToString("D");
    }

    private static async Task<string> ComputeRequestHashAsync(ActionExecutingContext context, string path, CancellationToken cancellationToken) {
        var payload = new SortedDictionary<string, object?>(context.ActionArguments, StringComparer.Ordinal);
        foreach ((string key, object? value) in context.ActionArguments) {
            if (value is IFormFile file) {
                Stream stream = file.OpenReadStream();
                await using (stream) {
                    byte[] digest = await SHA256.HashDataAsync(stream, cancellationToken);
                    payload[key] = new { file.Length, ContentHash = Convert.ToHexString(digest) };
                }
            }
        }
        string serialized = JsonSerializer.Serialize(new {
            context.HttpContext.Request.Method,
            Path = path,
            Query = context.HttpContext.Request.QueryString.Value ?? string.Empty,
            Arguments = payload,
        }, RequestHashJsonOptions);
        byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes(serialized));
        return Convert.ToHexString(hash);
    }

    private static IdempotencyFilterOptions ValidateOptions(IdempotencyFilterOptions options) {
        if (!IdempotencyFilterOptions.IsValid(options)) {
            throw new InvalidOperationException(
                "Idempotency filter options require positive TTLs/timeouts and enough processing-TTL headroom for one renewal interval plus one store timeout.");
        }

        return options;
    }

    private enum LeaseMaintenanceStatus {
        Stopped = 0,
        OwnershipLost = 1,
    }
}
