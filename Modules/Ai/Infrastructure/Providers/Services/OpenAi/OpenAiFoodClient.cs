using System.Diagnostics.CodeAnalysis;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using System.Globalization;
using FoodDiary.Integrations.Http.Services;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Integrations.Http.Http;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Polly.CircuitBreaker;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

public sealed partial class OpenAiFoodClient(
    HttpClient httpClient,
    IOptions<OpenAiOptions> options,
    ILogger<OpenAiFoodClient> logger,
    TimeProvider? timeProvider = null,
    TimeSpan? overallRequestTimeout = null)
    : IOpenAiFoodClient {
    private const int MaxTransientRetries = 2;
    private static readonly TimeSpan DefaultOverallRequestTimeout = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan MaximumRetryDelay = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan[] RetryDelays = [
        TimeSpan.FromMilliseconds(250),
        TimeSpan.FromMilliseconds(750),
    ];

    private readonly OpenAiOptions _options = options.Value;
    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;
    private readonly TimeSpan _overallRequestTimeout = overallRequestTimeout is null or { Ticks: > 0 }
        ? overallRequestTimeout ?? DefaultOverallRequestTimeout
        : throw new ArgumentOutOfRangeException(nameof(overallRequestTimeout));

    public async Task<Result<AiProviderTokenBudget>> GetAnalyzeFoodImageTokenBudgetAsync(
        string imageUrl,
        string? userLanguage,
        string? description,
        string promptTemplate,
        CancellationToken cancellationToken, ProductImageAnalysis? product = null) {
        if (string.IsNullOrWhiteSpace(_options.ApiKey)) {
            return Result.Failure<AiProviderTokenBudget>(AiErrors.OpenAiFailed("OpenAI API key is not configured."));
        }

        object primary = BuildVisionRequest(_options.VisionModel, imageUrl, userLanguage, description, promptTemplate, _options.MaxOutputTokens, product);
        Result<long> primaryCount = await CountInputTokensAsync(primary, cancellationToken);
        if (primaryCount.IsFailure) {
            return Result.Failure<AiProviderTokenBudget>(primaryCount.Error);
        }

        long inputTokens = primaryCount.Value;
        if (!string.Equals(_options.VisionFallbackModel, _options.VisionModel, StringComparison.Ordinal)) {
            object fallback = BuildVisionRequest(_options.VisionFallbackModel, imageUrl, userLanguage, description, promptTemplate, _options.MaxOutputTokens, product);
            Result<long> fallbackCount = await CountInputTokensAsync(fallback, cancellationToken);
            if (fallbackCount.IsFailure) {
                return Result.Failure<AiProviderTokenBudget>(fallbackCount.Error);
            }

            inputTokens = Math.Max(inputTokens, fallbackCount.Value);
        }

        return Result.Success(new AiProviderTokenBudget(inputTokens, _options.MaxOutputTokens));
    }

    public async Task<Result<OpenAiFoodClientResponse<FoodVisionModel>>> AnalyzeFoodImageAsync(
        string imageUrl,
        string? userLanguage,
        string? description,
        string promptTemplate,
        CancellationToken cancellationToken, ProductImageAnalysis? product = null) {
        const string operation = "vision";
        if (string.IsNullOrWhiteSpace(_options.ApiKey)) {
            return Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(AiErrors.OpenAiFailed("OpenAI API key is not configured."));
        }

        string requestModel = _options.VisionModel;
        object request = BuildVisionRequest(requestModel, imageUrl, userLanguage, description, promptTemplate, _options.MaxOutputTokens, product);
        RequestOutcome response = await SendRequestAsync(request, operation, requestModel, cancellationToken);
        if (response is RequestOutcome.ModelRejected &&
            !string.Equals(_options.VisionFallbackModel, requestModel, StringComparison.Ordinal)) {
            IntegrationsTelemetry.AiFallbackCounter.Add(
                1,
                new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
                new KeyValuePair<string, object?>("fooddiary.ai.from_model", requestModel),
                new KeyValuePair<string, object?>("fooddiary.ai.to_model", _options.VisionFallbackModel));
            requestModel = _options.VisionFallbackModel;
            object fallback = BuildVisionRequest(requestModel, imageUrl, userLanguage, description, promptTemplate, _options.MaxOutputTokens, product);
            response = await SendRequestAsync(fallback, operation, requestModel, cancellationToken);
        }

        if (response is not RequestOutcome.Success success) {
            return Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(GetRequestError(response));
        }

        using JsonDocument json = success.Document;
        Result<FoodVisionModel> parsed = product is null
            ? OpenAiFoodResponseDecoder.Vision(ExtractOutputText(json))
            : OpenAiFoodResponseDecoder.ProductLabel(ExtractOutputText(json));
        if (parsed.IsFailure) {
            return Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(parsed.Error);
        }

        return Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(
            parsed.Value,
            operation,
            requestModel,
            ExtractUsage(json)));
    }

    public async Task<Result<AiProviderTokenBudget>> GetParseFoodTextTokenBudgetAsync(
        string text,
        string? userLanguage,
        string promptTemplate,
        CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(_options.ApiKey)) {
            return Result.Failure<AiProviderTokenBudget>(AiErrors.OpenAiFailed("OpenAI API key is not configured."));
        }

        object request = BuildTextParseRequest(_options.TextModel, text, userLanguage, promptTemplate, _options.MaxOutputTokens);
        Result<long> count = await CountInputTokensAsync(request, cancellationToken);
        return count.IsFailure
            ? Result.Failure<AiProviderTokenBudget>(count.Error)
            : Result.Success(new AiProviderTokenBudget(count.Value, _options.MaxOutputTokens));
    }

    public async Task<Result<OpenAiFoodClientResponse<FoodVisionModel>>> ParseFoodTextAsync(
        string text,
        string? userLanguage,
        string promptTemplate,
        CancellationToken cancellationToken) {
        const string operation = "text-parse";
        if (string.IsNullOrWhiteSpace(_options.ApiKey)) {
            return Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(AiErrors.OpenAiFailed("OpenAI API key is not configured."));
        }

        string requestModel = _options.TextModel;
        object request = BuildTextParseRequest(requestModel, text, userLanguage, promptTemplate, _options.MaxOutputTokens);
        RequestOutcome response = await SendRequestAsync(request, operation, requestModel, cancellationToken);
        if (response is not RequestOutcome.Success success) {
            return Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(GetRequestError(response));
        }

        using JsonDocument json = success.Document;
        Result<FoodVisionModel> parsed = OpenAiFoodResponseDecoder.Vision(ExtractOutputText(json));
        if (parsed.IsFailure) {
            return Result.Failure<OpenAiFoodClientResponse<FoodVisionModel>>(parsed.Error);
        }

        return Result.Success(new OpenAiFoodClientResponse<FoodVisionModel>(
            parsed.Value,
            operation,
            requestModel,
            ExtractUsage(json)));
    }

    public async Task<Result<AiProviderTokenBudget>> GetCalculateNutritionTokenBudgetAsync(
        IReadOnlyList<FoodVisionItemModel> items,
        string promptTemplate,
        CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(_options.ApiKey)) {
            return Result.Failure<AiProviderTokenBudget>(AiErrors.OpenAiFailed("OpenAI API key is not configured."));
        }

        object request = BuildNutritionRequest(_options.TextModel, items, promptTemplate, _options.MaxOutputTokens);
        Result<long> count = await CountInputTokensAsync(request, cancellationToken);
        return count.IsFailure
            ? Result.Failure<AiProviderTokenBudget>(count.Error)
            : Result.Success(new AiProviderTokenBudget(count.Value, _options.MaxOutputTokens));
    }

    public async Task<Result<OpenAiFoodClientResponse<FoodNutritionModel>>> CalculateNutritionAsync(
        IReadOnlyList<FoodVisionItemModel> items,
        string promptTemplate,
        CancellationToken cancellationToken) {
        const string operation = "nutrition";
        if (string.IsNullOrWhiteSpace(_options.ApiKey)) {
            return Result.Failure<OpenAiFoodClientResponse<FoodNutritionModel>>(AiErrors.OpenAiFailed("OpenAI API key is not configured."));
        }

        string requestModel = _options.TextModel;
        object request = BuildNutritionRequest(requestModel, items, promptTemplate, _options.MaxOutputTokens);
        RequestOutcome response = await SendRequestAsync(request, operation, requestModel, cancellationToken);
        if (response is not RequestOutcome.Success success) {
            return Result.Failure<OpenAiFoodClientResponse<FoodNutritionModel>>(GetRequestError(response));
        }

        using JsonDocument json = success.Document;
        Result<FoodNutritionModel> parsed = OpenAiFoodResponseDecoder.Nutrition(ExtractOutputText(json), items.Count);
        if (parsed.IsFailure) {
            return Result.Failure<OpenAiFoodClientResponse<FoodNutritionModel>>(parsed.Error);
        }

        return Result.Success(new OpenAiFoodClientResponse<FoodNutritionModel>(
            parsed.Value,
            operation,
            requestModel,
            ExtractUsage(json)));
    }

    private async Task<Result<long>> CountInputTokensAsync(object payload, CancellationToken cancellationToken) {
        JsonObject inputTokenPayload = JsonSerializer.SerializeToNode(payload) as JsonObject
            ?? throw new InvalidOperationException("OpenAI input token payload must be a JSON object.");
        inputTokenPayload.Remove("max_output_tokens");
        inputTokenPayload.Remove("store");
        string requestBody = inputTokenPayload.ToJsonString();
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/responses/input_tokens");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);
        request.Content = new StringContent(requestBody, Encoding.UTF8, "application/json");

        HttpResponseMessage response;
        try {
            response = await httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
        } catch (Exception ex) when (ex is HttpRequestException or BrokenCircuitException) {
            return HandleInputTokenTransportFailure(ex);
        } catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested) {
            logger.LogWarning("OpenAI input token count request timed out.");
            return Result.Failure<long>(AiErrors.OpenAiFailed("OpenAI input token count request timed out."));
        }

        using HttpResponseMessage _ = response;
        string responseBody;
        try {
            responseBody = await BoundedHttpContentReader.ReadAsStringAsync(
                response.Content,
                BoundedHttpContentReader.DefaultMaxResponseBodyBytes,
                BoundedHttpContentReader.DefaultReadTimeout,
                cancellationToken);
        } catch (Exception exception) when (exception is InvalidDataException or TimeoutException) {
            logger.LogWarning("OpenAI input token count response body was oversized or exceeded its read deadline.");
            return Result.Failure<long>(AiErrors.InvalidResponse("OpenAI input token count response was invalid."));
        }
        if (!response.IsSuccessStatusCode) {
            logger.LogWarning(
                "OpenAI input token count request failed. Status={Status} Summary={Summary}",
                (int)response.StatusCode,
                OpenAiErrorMetadata.Read(responseBody).Summary);
            return Result.Failure<long>(AiErrors.OpenAiFailed("OpenAI input token count request was rejected."));
        }

        try {
            using var json = JsonDocument.Parse(responseBody, new JsonDocumentOptions {
                MaxDepth = BoundedHttpContentReader.DefaultJsonMaxDepth,
            });
            if (json.RootElement.ValueKind == JsonValueKind.Object &&
                json.RootElement.TryGetProperty("input_tokens", out JsonElement tokensElement) &&
                tokensElement.ValueKind == JsonValueKind.Number &&
                tokensElement.TryGetInt64(out long inputTokens) &&
                inputTokens > 0) {
                return Result.Success(inputTokens);
            }
        } catch (JsonException ex) {
            logger.LogWarning(ex, "OpenAI input token count response was invalid JSON.");
        }

        return Result.Failure<long>(AiErrors.InvalidResponse("OpenAI input token count response was invalid."));
    }

    private Result<long> HandleInputTokenTransportFailure(Exception exception) {
        if (exception is BrokenCircuitException) {
            logger.LogWarning(exception, "OpenAI input token count circuit is open.");
            return Result.Failure<long>(AiErrors.OpenAiFailed("OpenAI is temporarily unavailable."));
        }

        logger.LogWarning(exception, "OpenAI input token count request failed due to transport error.");
        return Result.Failure<long>(AiErrors.OpenAiFailed("OpenAI input token count request failed."));
    }

    [ExcludeFromCodeCoverage]
    private async Task<RequestOutcome> SendRequestAsync(
        object payload,
        string operation,
        string model,
        CancellationToken cancellationToken) {
        long started = _timeProvider.GetTimestamp();
        string outcome = "failure";
        try {
            RequestOutcome result = await SendRequestCoreAsync(payload, operation, model, cancellationToken);
            outcome = result is RequestOutcome.Success ? "success" : "failure";
            return result;
        } catch (OperationCanceledException) {
            outcome = "canceled";
            throw;
        } finally {
            IntegrationsTelemetry.AiRequestDuration.Record(
                _timeProvider.GetElapsedTime(started).TotalMilliseconds,
                new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
                new KeyValuePair<string, object?>("fooddiary.ai.model", model),
                new KeyValuePair<string, object?>("fooddiary.ai.outcome", outcome));
        }
    }

    [ExcludeFromCodeCoverage]
    private async Task<RequestOutcome> SendRequestCoreAsync(
        object payload,
        string operation,
        string model,
        CancellationToken cancellationToken) {
        string requestBody = JsonSerializer.Serialize(payload);
        using var overallDeadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        overallDeadline.CancelAfter(_overallRequestTimeout);

        for (int attempt = 0; attempt <= MaxTransientRetries; attempt++) {
            using HttpRequestMessage request = CreateResponseRequest(requestBody);

            HttpResponseMessage response;
            try {
                response = await httpClient.SendAsync(
                    request,
                    HttpCompletionOption.ResponseHeadersRead,
                    overallDeadline.Token);
            } catch (Exception ex) when (ex is HttpRequestException or BrokenCircuitException) {
                return HandleResponseTransportFailure(ex, operation, model);
            } catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested) {
                logger.LogWarning(ex, "OpenAI request timed out.");
                RecordAiRequest(operation, model, "timeout");
                return new RequestOutcome.Failure(AiErrors.OpenAiFailed("OpenAI request timed out."));
            }

            using HttpResponseMessage _ = response;
            (bool IsSuccess, string? Body, Error Error) responseBody = await ReadResponseBodyWithinDeadlineAsync(
                response.Content, operation,
                model,
                overallDeadline.Token,
                cancellationToken);
            if (!responseBody.IsSuccess) {
                return new RequestOutcome.Failure(responseBody.Error);
            }

            if (!response.IsSuccessStatusCode) {
                var metadata = OpenAiErrorMetadata.Read(responseBody.Body!);
                (bool ShouldRetry, Error Error) failedResponse;
                try {
                    failedResponse = await HandleFailedResponseAsync(
                        response,
                        metadata.Summary,
                        attempt,
                        operation,
                        model,
                        overallDeadline.Token);
                } catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
                    RecordAiRequest(operation, model, "timeout");
                    return new RequestOutcome.Failure(AiErrors.OpenAiFailed("OpenAI request deadline expired."));
                }
                if (failedResponse.ShouldRetry) {
                    continue;
                }

                return metadata.IsModelRejection(response.StatusCode)
                    ? new RequestOutcome.ModelRejected(failedResponse.Error)
                    : new RequestOutcome.Failure(failedResponse.Error);
            }

            return ParseSuccessfulResponse(responseBody.Body!, operation, model);
        }

        RecordAiRequest(operation, model, "retry_exhausted");
        return new RequestOutcome.Failure(AiErrors.OpenAiFailed("OpenAI request failed after retries."));
    }

    private RequestOutcome HandleResponseTransportFailure(
        Exception exception,
        string operation,
        string model) {
        if (exception is BrokenCircuitException) {
            logger.LogWarning(exception, "OpenAI request circuit is open.");
            RecordAiRequest(operation, model, "circuit_open");
            return new RequestOutcome.Failure(AiErrors.OpenAiFailed("OpenAI is temporarily unavailable."));
        }

        logger.LogWarning(exception, "OpenAI request failed due to transport error.");
        RecordAiRequest(operation, model, "transport_error");
        return new RequestOutcome.Failure(AiErrors.OpenAiFailed("OpenAI transport error."));
    }

    private HttpRequestMessage CreateResponseRequest(string requestBody) {
        var request = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/responses");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);
        request.Content = new StringContent(requestBody, Encoding.UTF8, "application/json");
        return request;
    }

    private static async Task<(bool IsSuccess, string? Body, Error Error)> ReadResponseBodyAsync(
        HttpContent content,
        string operation,
        string model,
        CancellationToken cancellationToken) {
        try {
            string body = await BoundedHttpContentReader.ReadAsStringAsync(
                content,
                BoundedHttpContentReader.DefaultMaxResponseBodyBytes,
                BoundedHttpContentReader.DefaultReadTimeout,
                cancellationToken);
            return (true, body, Error.None);
        } catch (InvalidDataException) {
            RecordAiRequest(operation, model, "oversized_response");
            return (false, null, AiErrors.InvalidResponse("OpenAI response exceeded the configured size limit."));
        } catch (TimeoutException) {
            RecordAiRequest(operation, model, "response_body_timeout");
            return (false, null, AiErrors.InvalidResponse("OpenAI response body exceeded its read deadline."));
        }
    }

    private static async Task<(bool IsSuccess, string? Body, Error Error)> ReadResponseBodyWithinDeadlineAsync(
        HttpContent content,
        string operation,
        string model,
        CancellationToken deadlineToken,
        CancellationToken callerToken) {
        try {
            return await ReadResponseBodyAsync(content, operation, model, deadlineToken);
        } catch (OperationCanceledException) when (!callerToken.IsCancellationRequested) {
            RecordAiRequest(operation, model, "timeout");
            return (false, null, AiErrors.OpenAiFailed("OpenAI request deadline expired."));
        }
    }

    private static RequestOutcome ParseSuccessfulResponse(
        string responseBody,
        string operation,
        string model) {
        try {
            var json = JsonDocument.Parse(responseBody, new JsonDocumentOptions {
                MaxDepth = BoundedHttpContentReader.DefaultJsonMaxDepth,
            });
            RecordAiRequest(operation, model, "success");
            AiTokenUsage? usage = ExtractUsage(json);
            if (usage is not null) {
                IntegrationsTelemetry.AiTokenCounter.Add(usage.InputTokens,
                    new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
                    new KeyValuePair<string, object?>("fooddiary.ai.model", model),
                    new KeyValuePair<string, object?>("fooddiary.ai.token_type", "input"));
                IntegrationsTelemetry.AiTokenCounter.Add(usage.OutputTokens,
                    new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
                    new KeyValuePair<string, object?>("fooddiary.ai.model", model),
                    new KeyValuePair<string, object?>("fooddiary.ai.token_type", "output"));
            }
            return new RequestOutcome.Success(json);
        } catch (JsonException) {
            RecordAiRequest(operation, model, "invalid_json");
            return new RequestOutcome.Failure(AiErrors.InvalidResponse("OpenAI returned an invalid JSON response."));
        }
    }

    // Callers have already handled Success; the private request pipeline returns only these failure cases.
    private static Error GetRequestError(RequestOutcome response) => response is RequestOutcome.Failure failure
        ? failure.Error
        : ((RequestOutcome.ModelRejected)response.Value!).Error;

    private union RequestOutcome(RequestOutcome.Success, RequestOutcome.Failure, RequestOutcome.ModelRejected) {
        public sealed record Success(JsonDocument Document);
        public sealed record Failure(Error Error);
        public sealed record ModelRejected(Error Error);
    }

    private async Task<(bool ShouldRetry, Error Error)> HandleFailedResponseAsync(
        HttpResponseMessage response,
        string summary,
        int attempt,
        string operation,
        string model,
        CancellationToken cancellationToken) {
        int statusCode = (int)response.StatusCode;
        string? requestId = response.Headers.TryGetValues("x-request-id", out IEnumerable<string>? values)
            ? string.Join(',', values)
            : null;

        if (response.StatusCode == HttpStatusCode.TooManyRequests) {
            if (attempt < MaxTransientRetries) {
                logger.LogWarning(
                    "OpenAI transient failure on attempt {Attempt}. Status={Status} RequestId={RequestId} Summary={Summary}. Retrying.",
                    attempt + 1,
                    statusCode,
                    requestId ?? "n/a",
                    summary);
                await Task.Delay(ResolveRetryDelay(response, attempt), _timeProvider, cancellationToken);
            } else {
                logger.LogWarning(
                    "OpenAI transient failure exhausted retries. Status={Status} RequestId={RequestId} Summary={Summary}",
                    statusCode,
                    requestId ?? "n/a",
                    summary);
            }

            if (attempt < MaxTransientRetries) {
                return (true, Error.None);
            }

            RecordAiRequest(operation, model, "rate_limit_exhausted");
            return (false, AiErrors.OpenAiFailed("OpenAI rate limit retries were exhausted."));
        }

        logger.LogWarning(
            "OpenAI request failed. Status={Status} RequestId={RequestId} Summary={Summary}",
            statusCode,
            requestId ?? "n/a",
            summary);

        RecordAiRequest(operation, model, string.Create(CultureInfo.InvariantCulture, $"http_{statusCode}"));
        return (false, AiErrors.OpenAiFailed($"OpenAI error {response.StatusCode}: {summary}"));
    }

    private static object BuildVisionRequest(
        string model,
        string imageUrl,
        string? userLanguage,
        string? description,
        string promptTemplate,
        int maxOutputTokens, ProductImageAnalysis? product = null) =>
        product is not null ? OpenAiProductLabelRequest.Build(model, imageUrl, product, userLanguage, description, promptTemplate, maxOutputTokens) :
        OpenAiRequestFactory.BuildVisionRequest(model, imageUrl, userLanguage, description, promptTemplate, maxOutputTokens);

    private static object BuildTextParseRequest(
        string model,
        string text,
        string? userLanguage,
        string promptTemplate,
        int maxOutputTokens) =>
        OpenAiRequestFactory.BuildTextParseRequest(model, text, userLanguage, promptTemplate, maxOutputTokens);

    private static object BuildNutritionRequest(
        string model,
        IReadOnlyList<FoodVisionItemModel> items,
        string promptTemplate,
        int maxOutputTokens) =>
        OpenAiRequestFactory.BuildNutritionRequest(model, items, promptTemplate, maxOutputTokens);

    private static string? ExtractOutputText(JsonDocument json) {
        if (json.RootElement.ValueKind != JsonValueKind.Object ||
            !json.RootElement.TryGetProperty("output", out JsonElement output) ||
            output.ValueKind != JsonValueKind.Array) {
            return null;
        }

        foreach (JsonElement item in output.EnumerateArray()) {
            if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("content", out JsonElement content) || content.ValueKind != JsonValueKind.Array) {
                continue;
            }

            foreach (JsonElement part in content.EnumerateArray()) {
                if (part.ValueKind == JsonValueKind.Object &&
                    part.TryGetProperty("type", out JsonElement type) &&
                    type.ValueKind == JsonValueKind.String &&
                    string.Equals(type.GetString(), "output_text", StringComparison.Ordinal) &&
                    part.TryGetProperty("text", out JsonElement text) &&
                    text.ValueKind == JsonValueKind.String) {
                    return text.GetString();
                }
            }
        }

        return null;
    }

    private static void RecordAiRequest(string operation, string model, string outcome) {
        IntegrationsTelemetry.AiRequestCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
            new KeyValuePair<string, object?>("fooddiary.ai.model", model),
            new KeyValuePair<string, object?>("fooddiary.ai.outcome", outcome));
    }

    private static AiTokenUsage? ExtractUsage(JsonDocument json) {
        if (json.RootElement.ValueKind != JsonValueKind.Object ||
            !json.RootElement.TryGetProperty("usage", out JsonElement usage) ||
            usage.ValueKind != JsonValueKind.Object) {
            return null;
        }

        if (!TryGetNonNegativeInt32(usage, "input_tokens", out int input) ||
            !TryGetNonNegativeInt32(usage, "output_tokens", out int output)) {
            return null;
        }

        int total;
        if (usage.TryGetProperty("total_tokens", out JsonElement totalTokens)) {
            if (totalTokens.ValueKind != JsonValueKind.Number ||
                !totalTokens.TryGetInt32(out total) ||
                total < 0) {
                return null;
            }
        } else {
            long computedTotal = (long)input + output;
            if (computedTotal > int.MaxValue) {
                return null;
            }

            total = (int)computedTotal;
        }

        return AiTokenUsage.TryFromProviderCounts(input, output, total, out AiTokenUsage? tokenUsage) ? tokenUsage : null;
    }

    private static bool TryGetNonNegativeInt32(JsonElement parent, string propertyName, out int value) {
        value = 0;
        return parent.TryGetProperty(propertyName, out JsonElement element) &&
               (element.ValueKind == JsonValueKind.Number && element.TryGetInt32(out value) && value >= 0);
    }

    private TimeSpan ResolveRetryDelay(HttpResponseMessage response, int attempt) {
        TimeSpan delay = response.Headers.RetryAfter?.Delta ?? RetryDelays[attempt];
        if (response.Headers.RetryAfter?.Date is DateTimeOffset retryAt) {
            delay = retryAt - _timeProvider.GetUtcNow();
        }

        if (delay <= TimeSpan.Zero) {
            return TimeSpan.Zero;
        }

        return delay > MaximumRetryDelay ? MaximumRetryDelay : delay;
    }

}
