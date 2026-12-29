using System.Diagnostics.Metrics;
using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Polly.CircuitBreaker;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
[Collection("OpenAI provider")]
public sealed class WeeklyAnalysisClientTests {
    [Fact]
    public async Task WeeklyRetryCountsBothPostsAndOnlyTheSuccessfulGenerationUsage() {
        var attempts = new List<(string Stage, string Retry, string Status)>();
        long usage = 0;
        using var meter = new MeterListener();
        meter.InstrumentPublished = (instrument, listener) => {
            if (instrument.Name is "fooddiary.ai.http.attempts" or "fooddiary.ai.tokens") {
                listener.EnableMeasurementEvents(instrument);
            }
        };
        meter.SetMeasurementEventCallback<long>((instrument, value, tags, _) => {
            Dictionary<string, string> data = tags.ToArray().ToDictionary(x => x.Key, x => (string)x.Value!, StringComparer.Ordinal);
            if (data["fooddiary.ai.operation"] is not "weekly_nutrition_analysis") {
                return;
            }
            Assert.DoesNotContain("private", string.Join(',', data.Values), StringComparison.Ordinal);
            if (instrument.Name is "fooddiary.ai.tokens") {
                Assert.Equal("trial", data["fooddiary.ai.access"]);
                usage += value;
            } else {
                Assert.Equal(7, tags.Length);
                attempts.Add((data["fooddiary.ai.stage"], data["fooddiary.ai.retry"], data["fooddiary.ai.status"]));
            }
        });
        meter.Start();
        var operation = Guid.NewGuid();
        using var throttled = new HttpClient(new Handler(HttpStatusCode.TooManyRequests));
        using var success = new HttpClient(new Handler(HttpStatusCode.OK));
        using (new AiOperationContext(operation) { Trial = true }) {
            await Create(success).CountWeeklyAsync("private", "private", "weekly-v3", CancellationToken.None);
            await Create(throttled).SendWeeklyAsync("private", "private", "weekly-v3", CancellationToken.None);
        }
        using (new AiOperationContext(operation, 2) { Trial = true }) {
            await Create(success).SendWeeklyAsync("private", "private", "weekly-v3", CancellationToken.None);
        }
        Assert.Null(AiOperationContext.Current);
        Assert.Equal([("count", "no", "200"), ("generation", "no", "429"), ("generation", "yes", "200")], attempts);
        Assert.Equal(4730, usage);
    }

    [Fact]
    public async Task CountsTheSameStructuredRequestAndReadsUsage() {
        using var handler = new Handler(HttpStatusCode.OK);
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = Create(http);
        WeeklyProviderResponse budget = await client.CountWeeklyAsync("System", "Diary", "weekly-v3", CancellationToken.None);
        WeeklyProviderResponse answer = await client.SendWeeklyAsync("System", "Diary", "weekly-v3", CancellationToken.None);
        Assert.Equal(4120, budget.InputTokens);
        Assert.Equal(4120, answer.Usage!.InputTokens);
        Assert.Equal(610, answer.Usage.OutputTokens);
        Assert.Equal("{}", answer.Output);
        Assert.Equal(2, handler.Bodies.Count);
        using var count = JsonDocument.Parse(handler.Bodies[0]);
        using var send = JsonDocument.Parse(handler.Bodies[1]);
        foreach (string field in new[] { "input", "text", "model" }) {
            Assert.Equal(count.RootElement.GetProperty(field).GetRawText(), send.RootElement.GetProperty(field).GetRawText());
        }
        Assert.True(send.RootElement.GetProperty("text").GetProperty("format").GetProperty("schema")
            .GetProperty("properties").TryGetProperty("quality", out _));
        JsonElement messages = send.RootElement.GetProperty("input");
        Assert.Equal("system", messages[0].GetProperty("role").GetString());
        Assert.Equal("user", messages[1].GetProperty("role").GetString());
        Assert.False(send.RootElement.GetProperty("store").GetBoolean());
        Assert.Equal(1000, send.RootElement.GetProperty("max_output_tokens").GetInt32());
    }

    [Theory]
    [InlineData(HttpStatusCode.TooManyRequests, "rate_limited")]
    [InlineData(HttpStatusCode.BadGateway, "provider_error")]
    [InlineData(HttpStatusCode.BadRequest, "rejected")]
    public async Task ProviderFailuresAreRedactedAndNeverRetried(HttpStatusCode status, string error) {
        using var handler = new Handler(status);
        using var http = new HttpClient(handler);
        WeeklyProviderResponse result = await Create(http).SendWeeklyAsync("System", "Diary", "weekly-v3", CancellationToken.None);
        Assert.Equal(error, result.Failure);
        Assert.Equal(TimeSpan.FromMinutes(2), result.RetryAfter);
        Assert.Null(result.Output);
        Assert.Single(handler.Bodies);
    }

    [Fact]
    public async Task OpenCircuitNeverReportsAmbiguousTransportFailure() {
        using var handler = new BlockedHandler();
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = Create(http);
        Assert.Equal("circuit_open", (await client.CountWeeklyAsync("System", "Diary", "weekly-v3", CancellationToken.None)).Failure);
        Assert.Equal("circuit_open", (await client.SendWeeklyAsync("System", "Diary", "weekly-v3", CancellationToken.None)).Failure);
    }

    [ExcludeFromCodeCoverage]
    private sealed class BlockedHandler : HttpMessageHandler {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            throw new BrokenCircuitException();
    }

    private static OpenAiFoodClient Create(HttpClient http) => new(http, Options.Create(new OpenAiOptions { ApiKey = "test" }),
        NullLogger<OpenAiFoodClient>.Instance);

    [ExcludeFromCodeCoverage]
    private sealed class Handler(HttpStatusCode status) : HttpMessageHandler {
        public List<string> Bodies { get; } = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Bodies.Add(await request.Content!.ReadAsStringAsync(cancellationToken));
            string content = request.RequestUri!.AbsolutePath.EndsWith("/input_tokens", StringComparison.Ordinal)
                ? """{"input_tokens":4120}""" : """
                {"status":"completed","output":[{"content":[{"type":"output_text","text":"{}"}]}],
                 "usage":{"input_tokens":4120,"output_tokens":610}}
                """;
            var response = new HttpResponseMessage(status) { Content = new StringContent(content) };
            response.Headers.RetryAfter = new(TimeSpan.FromMinutes(2));
            return response;
        }
    }
}
