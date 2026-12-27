using FoodDiary.Modules.AiPromptTemplates.Contracts.Prompts;
using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using System.Diagnostics.Metrics;
using System.Net;
using System.Net.Http.Headers;
using FoodDiary.Testing.Assertions;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using Microsoft.Extensions.Logging.Abstractions;
using Polly.CircuitBreaker;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
[Collection("OpenAI provider")]
public sealed class OpenAiFoodServiceTests {
    private const string IntegrationsMeterName = "FoodDiary.Integrations";
    private const string VisionPrompt = "Analyze image. {{languageHint}} {{descriptionHint}}";
    private const string TextPrompt = "Parse text '{{userText}}'. {{languageHint}}";
    private const string NutritionPrompt = "Estimate nutrition for {{itemsJson}}.";

    private const string NutritionJson = """
        {
          "calories": 52,
          "protein": 0.3,
          "fat": 0.2,
          "carbs": 14,
          "fiber": 2.4,
          "alcohol": 0,
          "items": [
            {
              "name": "Apple",
              "amount": 100,
              "unit": "g",
              "calories": 52,
              "protein": 0.3,
              "fat": 0.2,
              "carbs": 14,
              "fiber": 2.4,
              "alcohol": 0
            }
          ]
        }
        """;

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ParseFoodTextAsync_RecordsProviderLatencyAndOnlyValidatedUsage(bool success) {
        var durations = new List<(double Duration, string? Outcome)>();
        var tokens = new List<(long Count, string? Type)>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meterListener) => {
            if (string.Equals(instrument.Meter.Name, IntegrationsMeterName, StringComparison.Ordinal) &&
                instrument.Name is "fooddiary.ai.request.duration" or "fooddiary.ai.tokens") {
                meterListener.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<double>((_, value, tags, _) => {
            Assert.Equal(3, tags.Length);
            durations.Add((value, GetTagValue(tags, "fooddiary.ai.outcome")));
        });
        listener.SetMeasurementEventCallback<long>((_, value, tags, _) => {
            Assert.Equal(4, tags.Length);
            Assert.Equal("premium", GetTagValue(tags, "fooddiary.ai.access"));
            tokens.Add((value, GetTagValue(tags, "fooddiary.ai.token_type")));
        });
        listener.Start();
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(_ => success
            ? CreateVisionSuccessResponse()
            : new HttpResponseMessage(HttpStatusCode.BadRequest) { Content = new StringContent("{}") }));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "fixture", TextModel = "fixture-model" });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result =
            await client.ParseFoodTextAsync("private fixture text", "en", TextPrompt, CancellationToken.None);

        Assert.Equal(success, result.IsSuccess);
        (double duration, string? outcome) = Assert.Single(durations);
        Assert.True(duration >= 0);
        Assert.Equal(success ? "success" : "failure", outcome);
        if (success) {
            (long Count, string? Type)[] expectedTokens = [(11L, "input"), (7L, "output")];
            Assert.Equal(expectedTokens, tokens);
        } else {
            Assert.Empty(tokens);
        }
    }

    [Theory]
    [InlineData("vision")]
    [InlineData("text")]
    [InlineData("nutrition")]
    public async Task FoodRecognition_DisablesProviderApplicationStateStorage(string operation) {
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(_ =>
            string.Equals(operation, "nutrition", StringComparison.Ordinal) ? CreateNutritionSuccessResponse() : CreateVisionSuccessResponse()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key" });
        Result result = operation switch {
            "vision" => await client.AnalyzeFoodImageAsync("https://example.test/meal.webp", "en", description: null, VisionPrompt, CancellationToken.None),
            "text" => await client.ParseFoodTextAsync("apple", "en", TextPrompt, CancellationToken.None),
            _ => await client.CalculateNutritionAsync([new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)], NutritionPrompt, CancellationToken.None),
        };
        Assert.True(result.IsSuccess);
        using var body = JsonDocument.Parse(CapturingHttpMessageHandler.LastRequestBody!);
        Assert.True(body.RootElement.TryGetProperty("store", out JsonElement store), "Provider state storage must be explicitly disabled.");
        Assert.False(store.GetBoolean());
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_PreservesDataUrlForTokenCountAndRecognition() {
        const string dataUrl = "data:image/png;base64,AQID";
        var requests = new List<string>();
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(request => {
            using var body = JsonDocument.Parse(CapturingHttpMessageHandler.LastRequestBody!);
            JsonElement image = body.RootElement["input"][0]["content"]
                .EnumerateArray().Single(item => string.Equals(item.GetProperty("type").GetString(), "input_image", StringComparison.Ordinal));
            Assert.Equal(dataUrl, image.GetProperty("image_url").GetString());
            string path = request.RequestUri!.AbsolutePath;
            requests.Add(path);
            return path.EndsWith("input_tokens", StringComparison.Ordinal)
                ? CreateTokenCountResponse(100) : CreateVisionSuccessResponse();
        }));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<AiProviderTokenBudget> budget = await client.GetAnalyzeFoodImageTokenBudgetAsync(dataUrl, "en", description: null, VisionPrompt, CancellationToken.None);
        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(dataUrl, "en", description: null, VisionPrompt, CancellationToken.None);

        Assert.True(budget.IsSuccess);
        Assert.True(result.IsSuccess);
        Assert.Equal(new[] { "/v1/responses/input_tokens", "/v1/responses/input_tokens", "/v1/responses" }, requests, StringComparer.Ordinal);
    }

    [Theory]
    [InlineData("vision")]
    [InlineData("text")]
    [InlineData("nutrition")]
    public async Task OpenAiOperations_WhenApiKeyIsMissing_ReturnOpenAiFailedError(string operation) {
        using var httpClient = new HttpClient(new CountingHttpMessageHandler(_ => CreateVisionSuccessResponse()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions());

        Result result = operation switch {
            "vision" => await client.AnalyzeFoodImageAsync(
                "https://cdn.example.com/meal.webp",
                "en",
                description: null,
                VisionPrompt,
                CancellationToken.None),
            "text" => await client.ParseFoodTextAsync("apple 100g", "en", TextPrompt, CancellationToken.None),
            _ => await client.CalculateNutritionAsync(
                [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
                NutritionPrompt,
                CancellationToken.None),
        };

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("API key", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetCalculateNutritionTokenBudgetAsync_OmitsResponseOnlyOutputBoundAndReturnsConfiguredBudget() {
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(_ => CreateTokenCountResponse(123)));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
            MaxOutputTokens = 2_048,
        });

        Result<AiProviderTokenBudget> result = await client.GetCalculateNutritionTokenBudgetAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(new AiProviderTokenBudget(123, 2_048), result.Value);
        Assert.Equal("https://api.openai.com/v1/responses/input_tokens", CapturingHttpMessageHandler.LastRequestUri?.AbsoluteUri);
        Assert.Contains("\"model\":\"text-model\"", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"input\":", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"text\":", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.DoesNotContain("\"max_output_tokens\"", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public void BuildVisionRequest_WhenTemplateContainsDescriptionPlaceholder_IncludesHintOnce() {
        object request = OpenAiRequestFactory.BuildVisionRequest(
            "vision-model",
            "https://cdn.example.com/meal.webp",
            "en",
            "salmon salad",
            VisionPrompt,
            maxOutputTokens: 512);

        string json = JsonSerializer.Serialize(request);

        Assert.Equal(1, json.Split("User hint:", StringSplitOptions.None).Length - 1);
        Assert.Equal(1, json.Split("salmon salad", StringSplitOptions.None).Length - 1);
    }

    [Fact]
    public void BuildNutritionRequest_WhenTemplateContainsItemsPlaceholder_IncludesItemsOnce() {
        object request = OpenAiRequestFactory.BuildNutritionRequest(
            "text-model",
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            maxOutputTokens: 512);

        string json = JsonSerializer.Serialize(request);

        Assert.Equal(1, json.Split("Apple", StringSplitOptions.None).Length - 1);
    }

    [Fact]
    public async Task GetAnalyzeFoodImageTokenBudgetAsync_ReservesLargerPrimaryOrFallbackInputCount() {
        var handler = new DelegateHttpMessageHandler((attempt, request) => {
            Assert.Equal("/v1/responses/input_tokens", request.RequestUri?.AbsolutePath);
            return CreateTokenCountResponse(attempt == 1 ? 100 : 140);
        });
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
            MaxOutputTokens = 4_096,
        });

        Result<AiProviderTokenBudget> result = await client.GetAnalyzeFoodImageTokenBudgetAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(new AiProviderTokenBudget(140, 4_096), result.Value);
        Assert.Equal(2, handler.CallCount);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenCountIsInvalid_FailsClosed() {
        using var httpClient = new HttpClient(new CountingHttpMessageHandler(_ => CreateTokenCountResponse(0)));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenCountHasWrongJsonType_FailsClosed() {
        using var httpClient = new HttpClient(new CountingHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new StringContent("""{"input_tokens":"not-a-number"}"""),
        }));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
    }

    [Theory]
    [InlineData("vision")]
    [InlineData("text")]
    [InlineData("nutrition")]
    public async Task TokenBudgetOperations_WhenApiKeyIsMissing_FailWithoutRequest(string operation) {
        var handler = new CountingHttpMessageHandler(_ => CreateTokenCountResponse(10));
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions());

        Result result = operation switch {
            "vision" => await client.GetAnalyzeFoodImageTokenBudgetAsync(
                "https://cdn.example.com/meal.webp",
                "en",
                description: null,
                VisionPrompt,
                CancellationToken.None),
            "text" => await client.GetParseFoodTextTokenBudgetAsync(
                "apple 100g",
                "en",
                TextPrompt,
                CancellationToken.None),
            _ => await client.GetCalculateNutritionTokenBudgetAsync(
                [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
                NutritionPrompt,
                CancellationToken.None),
        };

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Equal(0, handler.CallCount);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    public async Task GetAnalyzeFoodImageTokenBudgetAsync_WhenTokenCountFails_PropagatesFailure(
        int failingAttempt) {
        var handler = new DelegateHttpMessageHandler((attempt, _) =>
            attempt == failingAttempt
                ? new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("not-json") }
                : CreateTokenCountResponse(100));
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<AiProviderTokenBudget> result = await client.GetAnalyzeFoodImageTokenBudgetAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
        Assert.Equal(failingAttempt, handler.CallCount);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenTransportFails_ReturnsProviderFailure() {
        using var httpClient = new HttpClient(new ThrowingHttpMessageHandler(new HttpRequestException("boom")));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenCircuitIsOpen_ReturnsProviderFailure() {
        using var httpClient = new HttpClient(new ThrowingHttpMessageHandler(new BrokenCircuitException()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("temporarily unavailable", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenRequestTimesOut_ReturnsProviderFailure() {
        using var httpClient = new HttpClient(new ThrowingHttpMessageHandler(new TaskCanceledException("timeout")));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenResponseIsOversized_FailsClosed() {
        using var httpClient = new HttpClient(new CountingHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new ByteArrayContent(new byte[(1024 * 1024) + 1]),
        }));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
    }

    [Fact]
    public async Task GetParseFoodTextTokenBudgetAsync_WhenProviderRejectsRequest_ReturnsProviderFailure() {
        using var httpClient = new HttpClient(new CountingHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.BadRequest) {
            Content = new StringContent("""{"error":{"type":"invalid_request_error"}}"""),
        }));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<AiProviderTokenBudget> result = await client.GetParseFoodTextTokenBudgetAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenTransportFails_ReturnsOpenAiFailedError() {
        long? requestCount = null;
        string? outcome = null;
        using MeterListener listener = CreateIntegrationsListener(
            onRequest: (value, tags) => {
                requestCount = value;
                outcome = GetTagValue(tags, "fooddiary.ai.outcome");
            },
            onFallback: null);

        using var httpClient = new HttpClient(new ThrowingHttpMessageHandler(new HttpRequestException("boom")));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("transport error", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(1, requestCount);
        Assert.Equal("transport_error", outcome);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenCircuitIsOpen_ReturnsOpenAiFailedError() {
        string? outcome = null;
        using MeterListener listener = CreateIntegrationsListener(
            onRequest: (_, tags) => outcome = GetTagValue(tags, "fooddiary.ai.outcome"),
            onFallback: null);
        using var httpClient = new HttpClient(new ThrowingHttpMessageHandler(new BrokenCircuitException()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("temporarily unavailable", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("circuit_open", outcome);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenRateLimited_RetriesPrimaryModelAndReturnsUsage() {
        var attempts = new List<(string Status, string Retry, string Outcome)>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meter) => {
            if (instrument.Name is "fooddiary.ai.http.attempts") {
                meter.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<long>((_, _, tags, _) => {
            if (GetTagValue(tags, "fooddiary.ai.model") is "vision-primary") {
                attempts.Add((GetTagValue(tags, "fooddiary.ai.status") ?? string.Empty, GetTagValue(tags, "fooddiary.ai.retry") ?? string.Empty,
                    GetTagValue(tags, "fooddiary.ai.outcome") ?? string.Empty));
            }
        });
        listener.Start();
        var responses = new Queue<HttpResponseMessage>([
            new(HttpStatusCode.TooManyRequests) {
                Content = new StringContent("{\"error\":\"temporary\"}"),
            },
            CreateVisionSuccessResponse(),
        ]);

        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(responses));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Single(result.Value.Output.Value.Items);
        Assert.Equal("vision", result.Value.Operation);
        Assert.Equal("vision-primary", result.Value.Model);
        Assert.Equal(18, result.Value.Usage?.TotalTokens);
        Assert.Equal([("429", "no", "rate_limited"), ("200", "yes", "success")], attempts);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_ExhaustedBalanceDoesNotSpendMoreRequests() {
        var responses = new Queue<HttpResponseMessage>([
            new(HttpStatusCode.TooManyRequests) { Content = new StringContent("""{"error":{"code":"insufficient_quota"}}""") },
            CreateVisionSuccessResponse(),
        ]);
        using var http = new HttpClient(new SequenceHttpMessageHandler(responses));
        OpenAiFoodClient client = CreateClient(http, new OpenAiOptions { ApiKey = "test-key" });
        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp", "en", description: null, VisionPrompt, CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Single(responses).Dispose();
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenRateLimitRetriesAreExhausted_ReturnsFailure() {
        var handler = new DelegateHttpMessageHandler((_, _) => {
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests) {
                Content = new StringContent("""{"error":"temporary"}"""),
            };
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.Zero);
            return response;
        });
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Equal(3, handler.CallCount);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenRetryAfterDateIsPast_RetriesImmediately() {
        var handler = new DelegateHttpMessageHandler((attempt, _) => {
            if (attempt > 1) {
                return CreateNutritionSuccessResponse();
            }

            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests) {
                Content = new StringContent("""{"error":"temporary"}"""),
            };
            response.Headers.RetryAfter = new RetryConditionHeaderValue(DateTimeOffset.UtcNow.AddMinutes(-1));
            return response;
        });
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal(2, handler.CallCount);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenTransportFailureIsAmbiguous_DoesNotRepeatPaidPost() {
        var handler = new DelegateHttpMessageHandler((_, _) => throw new HttpRequestException("ambiguous"));
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.Multiple(() => {
            Assert.True(result.IsFailure);
            Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
            Assert.Equal(1, handler.CallCount);
        });
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_RequestsNormalizedCentersAndParsesLocation() {
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(_ => CreateVisionSuccessResponse()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-model",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        FoodVisionItemModel item = Assert.Single(result.Value.Output.Value.Items);
        Assert.Equal(0.42m, item.CenterX);
        Assert.Equal(0.58m, item.CenterY);
        Assert.Equal(0.88m, item.LocationConfidence);
        Assert.Contains("normalized from 0", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"centerX\"", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"locationConfidence\"", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"max_output_tokens\":4096", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenServerFails_DoesNotRetryPaidPost() {
        long? requestCount = null;
        string? outcome = null;
        using MeterListener listener = CreateIntegrationsListener(
            onRequest: (value, tags) => {
                requestCount = value;
                outcome = GetTagValue(tags, "fooddiary.ai.outcome");
            },
            onFallback: null);
        var handler = new DelegateHttpMessageHandler((_, _) => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable) {
            Content = new StringContent("{\"error\":\"temporarily unavailable\"}"),
        });
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("ServiceUnavailable", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(1, handler.CallCount);
        Assert.Equal(1, requestCount);
        Assert.Equal("http_503", outcome);
    }

    [Theory]
    [InlineData(HttpStatusCode.GatewayTimeout, "{}")]
    [InlineData(HttpStatusCode.BadGateway, """{"error":{"code":"model_not_found"}}""")]
    [InlineData(HttpStatusCode.ServiceUnavailable, "unavailable")]
    [InlineData(HttpStatusCode.RequestTimeout, "{}")]
    [InlineData(HttpStatusCode.InternalServerError, "")]
    [InlineData(HttpStatusCode.OK, "incomplete-json")]
    [InlineData(HttpStatusCode.BadRequest, """{"error":"bad request"}""")]
    [InlineData(HttpStatusCode.BadRequest, """{"error":{"code":"invalid_image"}}""")]
    [InlineData(HttpStatusCode.BadRequest, """{"error":{"code":"invalid_image","code":"unsupported_model"}}""")]
    [InlineData(HttpStatusCode.NotFound, """{"error":{"message":"model_not_found"}}""")]
    [InlineData(HttpStatusCode.Unauthorized, """{"error":{"code":"model_not_found"}}""")]
    public async Task AnalyzeFoodImageAsync_WithoutDefinitiveModelRejection_DoesNotRepeatPaidPost(
        HttpStatusCode status, string body) {
        var handler = new DelegateHttpMessageHandler((_, request) => {
            Assert.Equal(HttpMethod.Post, request.Method);
            return new HttpResponseMessage(status) { Content = new StringContent(body) };
        });
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(http, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "primary",
            VisionFallbackModel = "fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp", "en", description: null, VisionPrompt, CancellationToken.None);

        Assert.Multiple(
            () => Assert.True(result.IsFailure),
            () => Assert.Equal(1, handler.CallCount));
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, "unsupported_model")]
    [InlineData(HttpStatusCode.NotFound, "model_not_found")]
    [InlineData(HttpStatusCode.BadRequest, "model_not_found")]
    public async Task AnalyzeFoodImageAsync_WhenModelIsRejected_UsesFallbackAndRecordsMetric(HttpStatusCode status, string code) {
        long? fallbackCount = null;
        using MeterListener listener = CreateIntegrationsListener(
            onRequest: null,
            onFallback: (value, _) => fallbackCount = value);

        var responses = new Queue<HttpResponseMessage>([
            new(status) {
                Content = new StringContent(JsonSerializer.Serialize(new { error = new { code } })),
            },
            CreateVisionSuccessResponse(),
        ]);

        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(responses));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("vision-fallback", result.Value.Model);
        Assert.Equal(1, fallbackCount);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenFallbackMatchesPrimary_DoesNotRepeatRequest() {
        var handler = new DelegateHttpMessageHandler((_, _) => new HttpResponseMessage(HttpStatusCode.BadRequest) {
            Content = new StringContent("""{"error":{"code":"unsupported_model"}}"""),
        });
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-model",
            VisionFallbackModel = "vision-model",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal(1, handler.CallCount);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenPrimaryAndFallbackFail_ReturnsFallbackError() {
        var responses = new Queue<HttpResponseMessage>([
            new(HttpStatusCode.BadRequest) {
                Content = new StringContent("""{"error":{"code":"unsupported_model"}}"""),
            },
            new(HttpStatusCode.BadRequest) {
                Content = new StringContent("{\"error\":\"fallback rejected\"}"),
            },
        ]);

        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(responses));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Empty(responses);
        Assert.Contains("provider_error", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("fallback rejected", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenParsedVisionFails_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            CreateOpenAiSuccessResponse("not-json"),
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        OpenAiFoodClientResponse<FoodVisionModel> response = ResultAssert.Success(result);
        Error error = ResultAssert.Failure(response.Output, "Ai.InvalidResponse");
        Assert.Contains("Vision JSON invalid", error.Message, StringComparison.Ordinal);
        Assert.Equal(AiTokenUsage.FromCounts(11, 7, 18), response.Usage);
    }

    [Fact]
    public async Task AnalyzeFoodImageAsync_WhenOutputTextIsMissing_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new StringContent("""{"output":[{"content":[]}]}"""),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "vision-primary",
            VisionFallbackModel = "vision-fallback",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(
            "https://cdn.example.com/meal.webp",
            "en",
            description: null,
            VisionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
        Assert.Contains("Missing output text", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ParseFoodTextAsync_WhenRequestSucceeds_ReturnsVisionAndUsesLocalLanguageHint() {
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(_ => CreateVisionSuccessResponse()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.ParseFoodTextAsync(
            "apple 100g",
            " RU ",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("text-parse", result.Value.Operation);
        Assert.Equal("text-model", result.Value.Model);
        Assert.Contains("apple 100g", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("nameLocal in language", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("ru", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ParseFoodTextAsync_WhenLanguageIsBlank_UsesEnglishLanguageHint() {
        using var httpClient = new HttpClient(new CapturingHttpMessageHandler(_ => CreateVisionSuccessResponse()));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            TextModel = "text-model",
        });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.ParseFoodTextAsync(
            "apple 100g",
            " ",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Contains("set nameLocal to null", CapturingHttpMessageHandler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ParseFoodTextAsync_WhenOpenAiReturnsFailure_ReturnsError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.BadRequest) {
                Content = new StringContent("{\"error\":\"bad text\"}"),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "text-model" });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.ParseFoodTextAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("provider_error", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("bad text", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ParseFoodTextAsync_WhenParsedVisionFails_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            CreateOpenAiSuccessResponse("not-json"),
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "text-model" });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.ParseFoodTextAsync(
            "apple 100g",
            "en",
            TextPrompt,
            CancellationToken.None);

        OpenAiFoodClientResponse<FoodVisionModel> response = ResultAssert.Success(result);
        Error error = ResultAssert.Failure(response.Output, "Ai.InvalidResponse");
        Assert.Contains("Vision JSON invalid", error.Message, StringComparison.Ordinal);
        Assert.Equal(AiTokenUsage.FromCounts(11, 7, 18), response.Usage);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenResponseJsonIsInvalid_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new StringContent("""
                    {
                      "output": [
                        {
                          "content": [
                            {
                              "type": "output_text",
                              "text": "{not-json}"
                            }
                          ]
                        }
                      ]
                    }
                    """),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenOpenAiReturnsSuccess_ReturnsNutritionAndUsage() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            CreateNutritionSuccessResponse(),
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("", "Apple local", 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("nutrition", result.Value.Operation);
        Assert.Equal("test-model", result.Value.Model);
        Assert.Equal(52m, result.Value.Output.Value.Calories);
        Assert.Equal(18, result.Value.Usage?.TotalTokens);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenOutputTextIsMissing_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new StringContent("""{"output":[{"content":[]}]}"""),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
        Assert.Contains("Missing output text", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenOutputTextPropertiesHaveWrongTypes_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new StringContent("""{"output":[{"content":[{"type":123,"text":456}]}]}"""),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("null")]
    [InlineData("{}")]
    [InlineData("""{"input_tokens":12}""")]
    [InlineData("""{"output_tokens":7}""")]
    [InlineData("""{"input_tokens":"bad","output_tokens":7,"total_tokens":18}""")]
    [InlineData("""{"input_tokens":-1,"output_tokens":7}""")]
    [InlineData("""{"input_tokens":12,"output_tokens":7,"total_tokens":"bad"}""")]
    [InlineData("""{"input_tokens":12,"output_tokens":7,"total_tokens":-1}""")]
    [InlineData("""{"input_tokens":12,"output_tokens":7,"total_tokens":1}""")]
    [InlineData("""{"input_tokens":2147483647,"output_tokens":2147483647}""")]
    public async Task CalculateNutritionAsync_MissingOrInvalidUsage_PreservesNutritionWithoutTokenCounts(string? usage) {
        var response = new JsonObject { ["output"] = CreateOutput(NutritionJson) };
        if (usage is not null) {
            response["usage"] = JsonNode.Parse(usage);
        }

        OpenAiFoodClientResponse<FoodNutritionModel> nutrition = ResultAssert.Success(
            await CalculateFromResponseAsync(response.ToJsonString()));

        Assert.Equal(52m, nutrition.Output.Value.Calories);
        Assert.Null(nutrition.Usage);
    }

    [Fact]
    public async Task CalculateNutritionAsync_MissingTotal_ComputesTotalFromInputAndOutput() {
        var response = new JsonObject {
            ["output"] = CreateOutput(NutritionJson),
            ["usage"] = new JsonObject { ["input_tokens"] = 12, ["output_tokens"] = 7 },
        };

        OpenAiFoodClientResponse<FoodNutritionModel> nutrition = ResultAssert.Success(
            await CalculateFromResponseAsync(response.ToJsonString()));

        Assert.Equal(AiTokenUsage.FromCounts(12, 7, 19), nutrition.Usage);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenParsedNutritionIsNull_ReturnsInvalidResponseError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            CreateOpenAiSuccessResponse("null"),
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        OpenAiFoodClientResponse<FoodNutritionModel> response = ResultAssert.Success(result);
        Error error = ResultAssert.Failure(response.Output, "Ai.InvalidResponse");
        Assert.Contains("Nutrition response is empty", error.Message, StringComparison.Ordinal);
        Assert.Equal(AiTokenUsage.FromCounts(11, 7, 18), response.Usage);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenResponseBodyIsMalformedJson_ReturnsInvalidJsonError() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new StringContent("not-json"),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
        Assert.Contains("invalid JSON response", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenRequestTimesOut_DoesNotRetryPaidPost() {
        var handler = new DelegateHttpMessageHandler((callCount, _) => {
            if (callCount == 1) {
                throw new TaskCanceledException("timeout");
            }

            return CreateNutritionSuccessResponse();
        });
        using var httpClient = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.Multiple(() => {
            Assert.True(result.IsFailure);
            Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
            Assert.Equal(1, handler.CallCount);
        });
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenDeclaredResponseBodyExceedsLimit_FailsClosed() {
        using var httpClient = new HttpClient(new CountingHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new ByteArrayContent(new byte[(1024 * 1024) + 1]),
        }));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.Multiple(() => {
            Assert.True(result.IsFailure);
            Assert.Equal("Ai.InvalidResponse", result.Error.Code);
            Assert.Contains("size limit", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        });
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenRequestsTimeOut_ReturnsTimeoutError() {
        using var httpClient = new HttpClient(new ThrowingHttpMessageHandler(new TaskCanceledException("timeout")));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("timed out", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("", "empty")]
    [InlineData("""{"error":{"type":"invalid_request_error","code":"bad_code","message":"Bad request."}}""", "bad_code")]
    [InlineData("""{"error":{}}""", "provider_error")]
    [InlineData("""{"error":"provider supplied secret"}""", "provider_error")]
    [InlineData("not-json", "response_metadata_unavailable")]
    [InlineData("null", "response_metadata_unavailable")]
    [InlineData("[]", "response_metadata_unavailable")]
    public async Task CalculateNutritionAsync_WhenErrorBodyVaries_ReturnsDiagnosticMetadataWithoutProviderMessage(
        string responseBody,
        string expectedSummary) {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.BadRequest) {
                Content = new StringContent(responseBody),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Contains(expectedSummary, result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("Bad request.", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("provider supplied secret", result.Error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("""{"usage":{"total_tokens":1}}""")]
    [InlineData("""{"output":[{"content":[{"type":"input_text","text":"ignored"}]}]}""")]
    public async Task CalculateNutritionAsync_WithoutOutputText_RejectsResponse(string response) {
        Error error = ResultAssert.Failure(await CalculateFromResponseAsync(response), "Ai.InvalidResponse");

        Assert.Contains("Missing output text", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenFirstOutputHasNoContent_UsesNextText() {
        JsonArray output = CreateOutput(NutritionJson);
        output.Insert(0, new JsonObject());
        var response = new JsonObject { ["output"] = output };

        OpenAiFoodClientResponse<FoodNutritionModel> nutrition = ResultAssert.Success(
            await CalculateFromResponseAsync(response.ToJsonString()));

        Assert.Equal(52m, nutrition.Output.Value.Calories);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenErrorResponseContainsPromptData_DoesNotExposeRawBodyInErrorMessage() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.BadRequest) {
                Content = new StringContent("""
                    {
                      "error": {
                        "type": "invalid_request_error",
                        "message": "Request rejected."
                      },
                      "debugPrompt": "user uploaded salmon salad with private note"
                    }
                    """),
            },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("type=invalid_request_error", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("Request rejected.", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("salmon salad", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("debugPrompt", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenResponseBodyExceedsOverallDeadline_ReturnsDeadlineFailure() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new StreamContent(new BlockingReadStream()),
            },
        ])));
        OpenAiFoodClient client = CreateClient(
            httpClient,
            new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" },
            TimeSpan.FromMilliseconds(50));

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.OpenAiFailed", result.Error.Code);
        Assert.Contains("deadline expired", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task CalculateNutritionAsync_WhenResponseBodyReaderTimesOut_ReturnsInvalidResponse() {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) {
                Content = new TimeoutHttpContent(),
            },
        ])));
        OpenAiFoodClient client = CreateClient(
            httpClient,
            new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodNutritionModel>> result = await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);

        Assert.Multiple(
            () => Assert.True(result.IsFailure),
            () => Assert.Equal("Ai.InvalidResponse", result.Error.Code),
            () => Assert.Contains("read deadline", result.Error.Message, StringComparison.OrdinalIgnoreCase));
    }

    public static TheoryData<string, string> InvalidProviderPayloads() {
        var cases = new TheoryData<string, string>();
        foreach (string operation in new[] { "vision", "text-parse", "nutrition" }) {
            bool nutrition = string.Equals(operation, "nutrition", StringComparison.Ordinal);
            string item = nutrition
                ? """{"name":"Apple","amount":100,"unit":"g","calories":52,"protein":0.3,"fat":0.2,"carbs":14,"fiber":2.4,"alcohol":0}"""
                : """{"nameEn":"Apple","nameLocal":null,"amount":100,"unit":"g","confidence":0.9}""";
            JsonObject valid = JsonNode.Parse(nutrition
                ? """{"calories":52,"protein":0.3,"fat":0.2,"carbs":14,"fiber":2.4,"alcohol":0,"items":[]}"""
                : """{"items":[]}""")!.AsObject();
            valid["items"]!.AsArray().Add(JsonNode.Parse(item));
            cases.Add(operation, "{}");
            cases.Add(operation, "null");
            cases.Add(operation, "[]");
            foreach (JsonNode? items in new JsonNode?[] { null, JsonValue.Create(7), new JsonArray((JsonNode?)null) }) {
                JsonObject invalid = valid.DeepClone().AsObject();
                invalid["items"] = items;
                cases.Add(operation, invalid.ToJsonString());
            }
            foreach (string property in new[] { nutrition ? "name" : "nameEn", "unit", "amount" }) {
                JsonObject invalid = valid.DeepClone().AsObject();
                invalid["items"]!.AsArray()[0]!.AsObject().Remove(property);
                cases.Add(operation, invalid.ToJsonString());
            }
            foreach (string property in new[] { nutrition ? "name" : "nameEn", "unit" }) {
                foreach (string? value in new string?[] { null, " " }) {
                    JsonObject invalid = valid.DeepClone().AsObject();
                    invalid["items"]!.AsArray()[0]![property] = value;
                    cases.Add(operation, invalid.ToJsonString());
                }
            }
            if (nutrition) {
                valid.Remove("calories");
                cases.Add(operation, valid.ToJsonString());
            }
        }
        return cases;
    }

    [Theory]
    [MemberData(nameof(InvalidProviderPayloads))]
    public async Task ProviderResponse_WhenStructureInvalid_ReturnsInvalidResponse(string operation, string payload) {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            CreateOpenAiSuccessResponse(payload),
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "test-model",
            TextModel = "test-model",
        });
        Result result = operation switch {
            "vision" => BillableOutput(await client.AnalyzeFoodImageAsync("data:image/png;base64,AA==", "en", description: null, VisionPrompt, CancellationToken.None)),
            "text-parse" => BillableOutput(await client.ParseFoodTextAsync("apple", "en", TextPrompt, CancellationToken.None)),
            _ => BillableOutput(await client.CalculateNutritionAsync([new FoodVisionItemModel("Apple", NameLocal: null, 100, "g", 0.9m)], NutritionPrompt, CancellationToken.None)),
        };

        ResultAssert.Failure(result, "Ai.InvalidResponse");

        static Result BillableOutput<T>(Result<OpenAiFoodClientResponse<T>> result) {
            OpenAiFoodClientResponse<T> response = ResultAssert.Success(result);
            Assert.Equal(AiTokenUsage.FromCounts(11, 7, 18), response.Usage);
            return response.Output;
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task VisionResponse_WhenItemsEmpty_RemainsSuccessful(bool textParse) {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            CreateOpenAiSuccessResponse("""{"items":[]}"""),
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions {
            ApiKey = "test-key",
            VisionModel = "test-model",
            TextModel = "test-model",
        });
        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = textParse
            ? await client.ParseFoodTextAsync("no food", "en", TextPrompt, CancellationToken.None)
            : await client.AnalyzeFoodImageAsync("data:image/png;base64,AA==", "en", description: null, VisionPrompt, CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Empty(result.Value.Output.Value.Items);
    }

    [Theory]
    [InlineData("null")]
    [InlineData("1")]
    [InlineData("[]")]
    public async Task ProviderResponse_WhenOutputEntryIsNotObject_ReturnsInvalidResponse(string entry) {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) { Content = new StringContent("{\"output\":[" + entry + "]}") },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.ParseFoodTextAsync("apple", "en", TextPrompt, CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Ai.InvalidResponse", result.Error.Code);
    }

    [Fact]
    public async Task ProductLabel_CountAndRecognitionUseAllImagesAndPreserveUnknownValues() {
        string[] photos = ["data:image/png;base64,AQID", "data:image/png;base64,BAUG"];
        int calls = 0;
        using var http = new HttpClient(new CapturingHttpMessageHandler(request => {
            calls++;
            using var body = JsonDocument.Parse(CapturingHttpMessageHandler.LastRequestBody!);
            JsonElement root = body.RootElement;
            string?[] images = [.. root["input"][0]["content"].EnumerateArray()
                .Where(item => string.Equals(item.GetProperty("type").GetString(), "input_image", StringComparison.Ordinal))
                .Select(item => item.GetProperty("image_url").GetString())];
            Assert.Equal(photos, images, StringComparer.Ordinal);
            Assert.Equal("product_label", root["text"]["format"]["name"].GetString());
            Assert.Contains("Do not estimate nutrition", root["input"][0]["content"][0]["text"].GetString(), StringComparison.Ordinal);
            return request.RequestUri!.AbsolutePath.EndsWith("input_tokens", StringComparison.Ordinal)
                ? CreateTokenCountResponse(200)
                : CreateOpenAiSuccessResponse("""{"name":"Yogurt","brand":null,"baseAmount":100,"baseUnit":"g","calories":63.5,"protein":5,"fat":2,"carbs":6,"fiber":null,"alcohol":null,"notes":"Unreadable fiber"}""");
        }));
        OpenAiFoodClient client = CreateClient(http, new OpenAiOptions { ApiKey = "test-key", VisionModel = "primary", VisionFallbackModel = "fallback" });
        var product = new ProductImageAnalysis([photos[1]]);
        Result<AiProviderTokenBudget> budget = await client.GetAnalyzeFoodImageTokenBudgetAsync(photos[0], "ru", description: null, AiPromptCatalog.ProductLabelPrompt, CancellationToken.None, product);
        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync(photos[0], "ru", description: null, AiPromptCatalog.ProductLabelPrompt, CancellationToken.None, product);
        Assert.True(budget.IsSuccess);
        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal(3, calls);
        Assert.Empty(result.Value.Output.Value.Items);
        ProductLabelModel label = Assert.IsType<ProductLabelModel>(result.Value.Output.Value.ProductLabel);
        Assert.Equal(63.5m, label.Calories);
        Assert.Null(label.Fiber);
        Assert.Null(label.Alcohol);
    }

    [Theory]
    [InlineData("{\"baseAmount\":0}")]
    [InlineData("{\"calories\":-1}")]
    [InlineData("{\"baseUnit\":\"kg\"}")]
    [InlineData("null")]
    [InlineData("not json")]
    [InlineData("")]
    [InlineData(" ")]
    public async Task ProductLabel_InvalidProviderValuesAreRejected(string json) {
        using var http = new HttpClient(new CapturingHttpMessageHandler(_ => CreateOpenAiSuccessResponse(json)));
        OpenAiFoodClient client = CreateClient(http, new OpenAiOptions { ApiKey = "test-key" });
        Result<OpenAiFoodClientResponse<FoodVisionModel>> result = await client.AnalyzeFoodImageAsync("data:image/png;base64,AQID", "ru", description: null, VisionPrompt, CancellationToken.None, new ProductImageAnalysis([]));
        OpenAiFoodClientResponse<FoodVisionModel> response = ResultAssert.Success(result);
        ResultAssert.Failure(response.Output, "Ai.InvalidResponse");
        Assert.Equal(AiTokenUsage.FromCounts(11, 7, 18), response.Usage);
    }

    private static OpenAiFoodClient CreateClient(
        HttpClient httpClient,
        OpenAiOptions options,
        TimeSpan? overallRequestTimeout = null) {
        return new OpenAiFoodClient(
            httpClient,
            MsOptions.Create(options),
            NullLogger<OpenAiFoodClient>.Instance,
            overallRequestTimeout: overallRequestTimeout);
    }

    private static HttpResponseMessage CreateVisionSuccessResponse() {
        return new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new StringContent("""
                {
                  "output": [
                    {
                      "content": [
                        {
                          "type": "output_text",
                          "text": "{\"items\":[{\"nameEn\":\"Apple\",\"nameLocal\":null,\"amount\":100,\"unit\":\"g\",\"confidence\":0.97,\"centerX\":0.42,\"centerY\":0.58,\"locationConfidence\":0.88}]}"
                        }
                      ]
                    }
                  ],
                  "usage": {
                    "input_tokens": 11,
                    "output_tokens": 7,
                    "total_tokens": 18
                  }
                }
                """),
        };
    }

    private static HttpResponseMessage CreateTokenCountResponse(long inputTokens) =>
        new(HttpStatusCode.OK) {
            Content = new StringContent(JsonSerializer.Serialize(new { input_tokens = inputTokens })),
        };

    private static HttpResponseMessage CreateNutritionSuccessResponse() => CreateOpenAiSuccessResponse(NutritionJson);

    private static JsonArray CreateOutput(string text) =>
        [new JsonObject {
            ["content"] = new JsonArray(new JsonObject { ["type"] = "output_text", ["text"] = text }),
        }];

    private static HttpResponseMessage CreateOpenAiSuccessResponse(string outputText) {
        var response = new JsonObject {
            ["output"] = CreateOutput(outputText),
            ["usage"] = new JsonObject { ["input_tokens"] = 11, ["output_tokens"] = 7, ["total_tokens"] = 18 },
        };
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(response.ToJsonString()) };
    }

    private static async Task<Result<OpenAiFoodClientResponse<FoodNutritionModel>>> CalculateFromResponseAsync(string response) {
        using var httpClient = new HttpClient(new SequenceHttpMessageHandler(new Queue<HttpResponseMessage>([
            new(HttpStatusCode.OK) { Content = new StringContent(response) },
        ])));
        OpenAiFoodClient client = CreateClient(httpClient, new OpenAiOptions { ApiKey = "test-key", TextModel = "test-model" });

        return await client.CalculateNutritionAsync(
            [new FoodVisionItemModel("Apple", NameLocal: null, 100m, "g", 0.9m)],
            NutritionPrompt,
            CancellationToken.None);
    }

    private static MeterListener CreateIntegrationsListener(
        Action<long, ReadOnlySpan<KeyValuePair<string, object?>>>? onRequest,
        Action<long, ReadOnlySpan<KeyValuePair<string, object?>>>? onFallback) {
        var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meterListener) => {
            if (!string.Equals(instrument.Meter.Name, IntegrationsMeterName, StringComparison.Ordinal)) {
                return;
            }

            if (instrument.Name is "fooddiary.ai.requests" or "fooddiary.ai.fallbacks") {
                meterListener.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) => {
            switch (instrument.Name) {
                case "fooddiary.ai.requests":
                    onRequest?.Invoke(value, tags);
                    break;
                case "fooddiary.ai.fallbacks":
                    onFallback?.Invoke(value, tags);
                    break;
            }
        });
        listener.Start();
        return listener;
    }

    private static string? GetTagValue(ReadOnlySpan<KeyValuePair<string, object?>> tags, string key) {
        foreach (KeyValuePair<string, object?> tag in tags) {
            if (string.Equals(tag.Key, key, StringComparison.Ordinal)) {
                return tag.Value?.ToString();
            }
        }

        return null;
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingHttpMessageHandler(Exception exception) : HttpMessageHandler {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromException<HttpResponseMessage>(exception);
    }

    [ExcludeFromCodeCoverage]
    private sealed class BlockingReadStream : Stream {
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position {
            get => throw new NotSupportedException();
            set => throw new NotSupportedException();
        }

        public override void Flush() {
        }

        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        public override async ValueTask<int> ReadAsync(
            Memory<byte> buffer,
            CancellationToken cancellationToken = default) {
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            return 0;
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class TimeoutHttpContent : HttpContent {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            Task.FromException(new TimeoutException("read timed out"));

        protected override bool TryComputeLength(out long length) {
            length = 0;
            return false;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class SequenceHttpMessageHandler(Queue<HttpResponseMessage> responses) : HttpMessageHandler {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            if (responses.Count == 0) {
                throw new InvalidOperationException("No more responses configured.");
            }

            return Task.FromResult(responses.Dequeue());
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class CapturingHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> responseFactory) : HttpMessageHandler {
        public static string? LastRequestBody { get; private set; }
        public static Uri? LastRequestUri { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            LastRequestUri = request.RequestUri;
            LastRequestBody = request.Content is null
                ? null
                : await request.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            return responseFactory(request);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class CountingHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> responseFactory) : HttpMessageHandler {
        public int CallCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            CallCount++;
            return Task.FromResult(responseFactory(request));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class DelegateHttpMessageHandler(Func<int, HttpRequestMessage, HttpResponseMessage> responseFactory) : HttpMessageHandler {
        public int CallCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            CallCount++;
            return Task.FromResult(responseFactory(CallCount, request));
        }
    }
}
