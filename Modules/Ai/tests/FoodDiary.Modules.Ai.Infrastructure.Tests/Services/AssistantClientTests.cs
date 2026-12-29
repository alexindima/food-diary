using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class AssistantClientTests {
    private const string Success = """
        {"status":"completed","output":[{"content":[{"type":"output_text","text":"answer"}]}],
         "usage":{"input_tokens":4120,"output_tokens":610,"total_tokens":4730}}
        """;

    [Fact]
    public async Task VerifyScopeBeforeEachTransferAndStopWhenRevoked() {
        using var handler = new Handler(HttpStatusCode.OK, Success);
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = Create(http);
        int checks = 0;
        var payload = new AssistantProviderRequest("Instructions", "Approved data", _ => Task.FromResult(++checks == 1));
        Assert.Equal(4120, (await client.CountAssistantAsync(payload, CancellationToken.None)).InputTokens);
        Assert.Equal("unavailable", (await client.SendAssistantAsync(payload, CancellationToken.None)).Failure);
        Assert.Equal(2, checks);
        Assert.Equal("/v1/responses/input_tokens", Assert.Single(handler.Paths));
    }

    [Fact]
    public async Task CountAndGenerationReceiveSameApprovedDataAndClosedSchemaOnly() {
        using var handler = new Handler(HttpStatusCode.OK, Success);
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = Create(http);
        var payload = new AssistantProviderRequest("System", "Approved data", _ => Task.FromResult(true));
        Assert.Equal(4120, (await client.CountAssistantAsync(payload, CancellationToken.None)).InputTokens);
        AssistantProviderResponse response = await client.SendAssistantAsync(payload, CancellationToken.None);
        Assert.Null(response.Failure);
        Assert.Equal("answer", response.Output);
        Assert.Equal(610, response.Usage!.OutputTokens);
        Assert.Equal(2, handler.Bodies.Count);
        using var count = JsonDocument.Parse(handler.Bodies[0]);
        using var generation = JsonDocument.Parse(handler.Bodies[1]);
        JsonElement input = generation.RootElement.GetProperty("input");
        Assert.True(JsonElement.DeepEquals(count.RootElement.GetProperty("input"), input));
        Assert.Equal(2, input.GetArrayLength());
        Assert.Equal("Approved data", input[1].GetProperty("content").GetString());
        Assert.Equal("System", input[0].GetProperty("content").GetString());
        Assert.False(generation.RootElement.GetProperty("store").GetBoolean());
        Assert.Equal(AssistantBudget.MaxOutputTokens, generation.RootElement.GetProperty("max_output_tokens").GetInt32());
        Assert.False(count.RootElement.TryGetProperty("max_output_tokens", out _));
        JsonElement format = generation.RootElement.GetProperty("text").GetProperty("format");
        Assert.True(format.GetProperty("strict").GetBoolean());
        Assert.False(format.GetProperty("schema").GetProperty("additionalProperties").GetBoolean());
        JsonElement schema = format.GetProperty("schema");
        Assert.Equal(8, schema.GetProperty("required").GetArrayLength());
        JsonProperty[] fields = [.. schema.GetProperty("properties").EnumerateObject()];
        Assert.Equal("askExperience", fields[0].Name);
        Assert.Equal("boolean", fields[0].Value.GetProperty("type").GetString());
        Assert.Equal("askExperience", schema.GetProperty("required")[0].GetString());
        Assert.Equal("text", fields[1].Name);
        Assert.Contains("No advice or proposals", fields[1].Value.GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.Equal("followUp", fields[2].Name);
        Assert.Equal("followUp", schema.GetProperty("required")[2].GetString());
        JsonElement question = schema.GetProperty("properties").GetProperty("followUp");
        Assert.Contains("what they noticed at the time", question.GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.Contains("without implying a benefit", question.GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.Contains("Do not name any foods again", question.GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.Contains("plain words and short sentences", schema.GetProperty("properties").GetProperty("text").GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.Equal(180, question.GetProperty("maxLength").GetInt32());
        Assert.Equal("string", question.GetProperty("type")[0].GetString());
        Assert.Equal("null", question.GetProperty("type")[1].GetString());
        Assert.Equal("suggestedReply", schema.GetProperty("required")[7].GetString());
        JsonElement hint = schema.GetProperty("properties").GetProperty("suggestedReply");
        Assert.Equal("string", hint.GetProperty("type")[0].GetString());
        Assert.Equal("null", hint.GetProperty("type")[1].GetString());
        Assert.Equal(140, hint.GetProperty("maxLength").GetInt32());
        Assert.Contains("neutral unfinished starter", hint.GetProperty("description").GetString(), StringComparison.Ordinal);
        Assert.True(JsonElement.DeepEquals(count.RootElement.GetProperty("text"), generation.RootElement.GetProperty("text")));
        Assert.Equal("/v1/responses", handler.Paths[1]);
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, true)]
    [InlineData(HttpStatusCode.RequestTimeout, true)]
    [InlineData(HttpStatusCode.TooManyRequests, false)]
    [InlineData(HttpStatusCode.BadRequest, false)]
    public async Task NoAutomaticRetriesOrProviderErrorDetails(HttpStatusCode status, bool ambiguous) {
        using var handler = new Handler(status, "private provider error");
        using var http = new HttpClient(handler);
        AssistantProviderResponse result = await Create(http).SendAssistantAsync(
            new AssistantProviderRequest("System", "Data", _ => Task.FromResult(true)), CancellationToken.None);
        Assert.Single(handler.Bodies);
        Assert.Equal(ambiguous, result.AmbiguousCharge);
        Assert.Null(result.Output);
        Assert.DoesNotContain("private", result.Failure, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("not json")]
    [InlineData("""{"status":"completed","output":[]}""")]
    [InlineData("""{"status":"completed","status":"incomplete","output":[]}""")]
    public async Task UnconfirmedGenerationRetainsReservation(string content) {
        using var handler = new Handler(HttpStatusCode.OK, content);
        using var http = new HttpClient(handler);
        AssistantProviderResponse result = await Create(http).SendAssistantAsync(
            new AssistantProviderRequest("System", "Data", _ => Task.FromResult(true)), CancellationToken.None);
        Assert.True(result.AmbiguousCharge);
        Assert.Null(result.Output);
        Assert.Single(handler.Bodies);
    }

    private static OpenAiFoodClient Create(HttpClient http) => new(http, Options.Create(new OpenAiOptions { ApiKey = "test" }),
        NullLogger<OpenAiFoodClient>.Instance);

    [ExcludeFromCodeCoverage]
    private sealed class Handler(HttpStatusCode status, string content) : HttpMessageHandler {
        public List<string> Bodies { get; } = [];
        public List<string> Paths { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Paths.Add(request.RequestUri!.AbsolutePath);
            Bodies.Add(await request.Content!.ReadAsStringAsync(cancellationToken));
            string body = request.RequestUri.AbsolutePath.EndsWith("/input_tokens", StringComparison.Ordinal)
                ? """{"input_tokens":4120}""" : content;
            return new HttpResponseMessage(status) { Content = new StringContent(body) };
        }
    }
}
