using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Integrations.Http.Http;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using Polly.CircuitBreaker;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

public sealed partial class OpenAiFoodClient : IWeeklyAnalysisClient {
    public string WeeklyModel => _options.TextModel;

    public Task<WeeklyProviderResponse> CountWeeklyAsync(string system, string data, string schema, CancellationToken cancellationToken) =>
        WeeklyPostAsync(system, data, schema, count: true, cancellationToken);

    public Task<WeeklyProviderResponse> SendWeeklyAsync(string system, string data, string schema, CancellationToken cancellationToken) =>
        WeeklyPostAsync(system, data, schema, count: false, cancellationToken);

    // One HTTP attempt per call. The report worker owns retries and must recheck access before every attempt.
    private async Task<WeeklyProviderResponse> WeeklyPostAsync(string system, string data, string schema, bool count, CancellationToken token) {
        if (string.IsNullOrWhiteSpace(_options.ApiKey) || string.IsNullOrWhiteSpace(WeeklyModel)) {
            return new WeeklyProviderResponse("configuration");
        }
        JsonObject payload = JsonSerializer.SerializeToNode(WeeklyReportRequest.Build(WeeklyModel, system, data, schema))!.AsObject();
        if (count) {
            payload.Remove("max_output_tokens");
            payload.Remove("store");
        }
        string address = count ? "https://api.openai.com/v1/responses/input_tokens" : "https://api.openai.com/v1/responses";
        using var request = new HttpRequestMessage(HttpMethod.Post, address);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);
        request.Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(_overallRequestTimeout);
        AiOperationContext? context = AiOperationContext.Current;
        using var log = new AttemptLog(logger, _timeProvider, WeeklyReportFormat.Operation, WeeklyModel,
            count ? "count" : "generation", context?.Id ?? Guid.NewGuid(), context?.Attempt ?? 1, token);
        WeeklyProviderResponse result;
        try {
            using HttpResponseMessage response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
            log.Observe(response);
            result = await BalanceExhaustedAsync(response, deadline.Token)
                ? new WeeklyProviderResponse("provider_balance")
                : await ReadWeeklyAsync(response, count, deadline.Token);
        } catch (OperationCanceledException) when (!token.IsCancellationRequested) {
            result = new WeeklyProviderResponse("timeout");
        } catch (BrokenCircuitException) {
            result = new WeeklyProviderResponse("circuit_open");
        } catch (Exception error) when (error is HttpRequestException or IOException or TimeoutException) {
            result = new WeeklyProviderResponse(error is TimeoutException ? "timeout" : "transport");
        } catch (Exception error) when (error is JsonException or InvalidDataException) {
            result = new WeeklyProviderResponse("invalid_response");
        }
        log.Count = result.InputTokens;
        log.Usage = result.Usage;
        if (result.Failure is not "rejected" || log.Failure is null) {
            log.Failure = result.Failure;
        }
        log.Record(result.RetryAfter);
        return result;
    }

    private async Task<WeeklyProviderResponse> ReadWeeklyAsync(HttpResponseMessage response, bool count, CancellationToken token) {
        if (!response.IsSuccessStatusCode) {
            RetryConditionHeaderValue? hint = response.Headers.RetryAfter;
            TimeSpan? wait = hint?.Delta ?? (hint?.Date - _timeProvider.GetUtcNow());
            return new WeeklyProviderResponse(response.StatusCode switch {
                HttpStatusCode.TooManyRequests => "rate_limited",
                HttpStatusCode.RequestTimeout => "timeout",
                >= HttpStatusCode.InternalServerError => "provider_error",
                _ => "rejected",
            }, RetryAfter: wait > TimeSpan.Zero ? wait : null);
        }

        string body = await BoundedHttpContentReader.ReadAsStringAsync(response.Content, 128 * 1024,
            BoundedHttpContentReader.DefaultReadTimeout, token);
        using var json = JsonDocument.Parse(body, new JsonDocumentOptions { MaxDepth = 16, AllowDuplicateProperties = false });
        JsonElement root = json.RootElement;
        if (count) {
            return root.ValueKind == JsonValueKind.Object && TryGetNonNegativeInt32(root, "input_tokens", out int tokens) && tokens > 0
                ? new WeeklyProviderResponse(InputTokens: tokens) : new WeeklyProviderResponse("invalid_response");
        }

        string? text = root.ValueKind == JsonValueKind.Object && root.TryGetProperty("status", out JsonElement status) &&
            status.ValueKind == JsonValueKind.String && status.ValueEquals("completed") ? ExtractOutputText(json) : null;
        return new WeeklyProviderResponse(string.IsNullOrWhiteSpace(text) ? "invalid_response" : null, Output: text, Usage: ExtractUsage(json));
    }
}
