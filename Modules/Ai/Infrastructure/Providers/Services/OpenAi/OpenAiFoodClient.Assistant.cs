using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Integrations.Http.Http;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using Polly.CircuitBreaker;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

public sealed partial class OpenAiFoodClient : IAssistantClient {
    public string AssistantModel => _options.TextModel;

    public Task<AssistantProviderResponse> CountAssistantAsync(AssistantProviderRequest request, CancellationToken cancellationToken) =>
        AssistantPostAsync(request, count: true, cancellationToken);

    public Task<AssistantProviderResponse> SendAssistantAsync(AssistantProviderRequest request, CancellationToken cancellationToken) =>
        AssistantPostAsync(request, count: false, cancellationToken);

    private async Task<AssistantProviderResponse> AssistantPostAsync(AssistantProviderRequest input, bool count, CancellationToken token) {
        if (string.IsNullOrWhiteSpace(_options.ApiKey) || AssistantModel is not AssistantBudget.Model) {
            return new AssistantProviderResponse("configuration");
        }

        // Explicit projection excludes dispatch credentials, IDs and the authorization callback.
        JsonObject payload = JsonSerializer.SerializeToNode(new {
            model = AssistantModel,
            input = new[] {
                new { role = "system", content = input.Instructions },
                new { role = "user", content = input.Data },
            },
            text = AssistantReplyFormat.Build(),
        })!.AsObject();
        if (!count) {
            payload["store"] = false;
            payload["max_output_tokens"] = AssistantBudget.MaxOutputTokens;
            payload["service_tier"] = "default";
            payload["reasoning"] = new JsonObject { ["effort"] = "low" };
        }

        const string address = "https://api.openai.com/v1/responses";
        using var request = new HttpRequestMessage(HttpMethod.Post, count ? address + "/input_tokens" : address);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiKey);
        request.Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(_overallRequestTimeout);
        if (!await input.CanTransferAsync(deadline.Token)) {
            return new AssistantProviderResponse("unavailable");
        }
        deadline.Token.ThrowIfCancellationRequested();
        using var log = new AttemptLog(logger, _timeProvider, AssistantReplyFormat.Operation, AssistantModel,
            count ? "count" : "generation", AiOperationContext.Current?.Id ?? Guid.NewGuid(), 1, token);
        AssistantProviderResponse result;
        try {
            using HttpResponseMessage response = await httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
            log.Observe(response);
            result = await ReadAssistantAsync(response, count, deadline.Token);
        } catch (OperationCanceledException) when (!token.IsCancellationRequested) {
            result = new AssistantProviderResponse("timeout", AmbiguousCharge: !count);
        } catch (BrokenCircuitException) {
            result = new AssistantProviderResponse("circuit_open");
        } catch (Exception error) when (error is HttpRequestException or IOException or TimeoutException or InvalidDataException or JsonException) {
            result = new AssistantProviderResponse("invalid_response", AmbiguousCharge: !count);
        }
        log.Count = result.InputTokens;
        log.Usage = result.Usage;
        log.Failure = result.Failure;
        return result;
    }

    private static async Task<AssistantProviderResponse> ReadAssistantAsync(HttpResponseMessage response, bool count, CancellationToken token) {
        if (!response.IsSuccessStatusCode) {
            return response.StatusCode switch {
                HttpStatusCode.TooManyRequests => new AssistantProviderResponse("rate_limited"),
                HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.BadRequest =>
                    new AssistantProviderResponse("rejected"),
                _ => new AssistantProviderResponse("provider_error", AmbiguousCharge: !count),
            };
        }

        string body = await BoundedHttpContentReader.ReadAsStringAsync(response.Content, 96 * 1024,
            BoundedHttpContentReader.DefaultReadTimeout, token);
        using var document = JsonDocument.Parse(body, new JsonDocumentOptions { MaxDepth = 16, AllowDuplicateProperties = false });
        JsonElement root = document.RootElement;
        if (count) {
            return root.ValueKind == JsonValueKind.Object && TryGetNonNegativeInt32(root, "input_tokens", out int tokens) && tokens > 0
                ? new AssistantProviderResponse(InputTokens: tokens) : new AssistantProviderResponse("invalid_response");
        }

        AiTokenUsage? usage = ExtractUsage(document);
        string? output = root.ValueKind == JsonValueKind.Object &&
            root.TryGetProperty("status", out JsonElement status) && status.ValueKind == JsonValueKind.String && status.ValueEquals("completed")
            ? ExtractOutputText(document) : null;
        return new AssistantProviderResponse(string.IsNullOrWhiteSpace(output) ? "invalid_response" : null, Output: output, Usage: usage,
            AmbiguousCharge: usage is null);
    }
}
