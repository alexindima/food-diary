using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class WeeklyAnalysisClientTests {
    [Fact]
    public async Task CountsTheSameStructuredRequestAndReadsUsage() {
        using var handler = new Handler(HttpStatusCode.OK);
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = Create(http);
        WeeklyProviderResponse budget = await client.CountWeeklyAsync("System", "Diary", CancellationToken.None);
        WeeklyProviderResponse answer = await client.SendWeeklyAsync("System", "Diary", CancellationToken.None);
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
        WeeklyProviderResponse result = await Create(http).SendWeeklyAsync("System", "Diary", CancellationToken.None);
        Assert.Equal(error, result.Failure);
        Assert.Equal(TimeSpan.FromMinutes(2), result.RetryAfter);
        Assert.Null(result.Output);
        Assert.Single(handler.Bodies);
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
