using System.Net;
using System.Text;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.RecipeImport;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using FoodDiary.Testing.Assertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
[Collection("OpenAI provider")]
public sealed class RecipeTranscriptionTests {
    [Fact]
    public async Task MissingConfiguration_IsRejectedBeforeTranscribing() {
        using var handler = new AudioHandler(HttpStatusCode.OK, "{}");
        using var http = new HttpClient(handler);
        var client = new OpenAiFoodClient(http, Options.Create(new OpenAiOptions { ApiKey = string.Empty }), NullLogger<OpenAiFoodClient>.Instance);

        ResultAssert.Failure(await client.TranscribeRecipeAudioAsync(new RecipeAudio([1], 1, SourceUrl: null), CancellationToken.None), "Ai.OpenAiFailed");
        Assert.Equal(0, handler.Calls);
    }

    [Theory]
    [InlineData(0, 1)]
    [InlineData(10485761, 1)]
    [InlineData(1, 0)]
    [InlineData(1, 301)]
    public async Task InvalidAudio_IsRejectedBeforeSending(int length, double duration) {
        using var handler = new AudioHandler(HttpStatusCode.OK, "{}");
        using var http = new HttpClient(handler);

        ResultAssert.Failure(await CreateClient(http).TranscribeRecipeAudioAsync(new RecipeAudio(new byte[length], duration, SourceUrl: null), CancellationToken.None), "Ai.InvalidRecipeVideo");
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task InvalidTranscript_PreservesMeteredUsage() {
        using var handler = new AudioHandler(HttpStatusCode.OK, """{"text":null,"usage":{"input_tokens":11,"output_tokens":7}}""");
        using var http = new HttpClient(handler);

        OpenAiFoodClientResponse<string> response = ResultAssert.Success(
            await CreateClient(http).TranscribeRecipeAudioAsync(new RecipeAudio([1], 1, SourceUrl: null), CancellationToken.None));

        ResultAssert.Failure(response.Output, "Ai.InvalidResponse");
        Assert.Equal(18, response.Usage?.TotalTokens);
    }

    [Fact]
    public async Task InternalCancellation_ReturnsDeadlineFailureWithoutRetrying() {
        using var handler = new CanceledAudioHandler();
        using var http = new HttpClient(handler);

        ResultAssert.Failure(await CreateClient(http).TranscribeRecipeAudioAsync(new RecipeAudio([1], 1, SourceUrl: null), CancellationToken.None), "Ai.OpenAiFailed");
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task Transcription_SendsOnlyWavAndModel_AndAcceptsDurationUsage() {
        using var handler = new AudioHandler(HttpStatusCode.OK, "{\"text\":\"180g yoghurt\",\"usage\":{\"type\":\"duration\",\"seconds\":1}}");
        using var http = new HttpClient(handler);
        OpenAiFoodClient client = CreateClient(http);
        OpenAiFoodClientResponse<string> result = ResultAssert.Success(await client.TranscribeRecipeAudioAsync(new RecipeAudio(Encoding.ASCII.GetBytes("RIFF-test-audio"), 1, "https://example.org/private-source"), CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal("https://api.openai.com/v1/audio/transcriptions", handler.Url),
            () => Assert.Contains("audio/wav", handler.Body, StringComparison.Ordinal),
            () => Assert.Contains("audio.wav", handler.Body, StringComparison.Ordinal),
            () => Assert.Contains("gpt-transcribe", handler.Body, StringComparison.Ordinal),
            () => Assert.DoesNotContain("private-source", handler.Body, StringComparison.Ordinal),
            () => Assert.Equal("180g yoghurt", result.Output.Value),
            () => Assert.Null(result.Usage));
    }

    [Fact]
    public async Task Transcription_ProviderFailure_IsNotRetried() {
        using var handler = new AudioHandler(HttpStatusCode.ServiceUnavailable, "provider-error");
        using var http = new HttpClient(handler);
        ResultAssert.Failure(await CreateClient(http).TranscribeRecipeAudioAsync(new RecipeAudio([1], 1, SourceUrl: null), CancellationToken.None), "Ai.OpenAiFailed");
        Assert.Equal(1, handler.Calls);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("{\"text\":null}")]
    [InlineData("not JSON")]
    public async Task Transcription_MalformedResponse_ReturnsControlledFailure(string response) {
        using var handler = new AudioHandler(HttpStatusCode.OK, response);
        using var http = new HttpClient(handler);
        ResultAssert.Failure(await CreateClient(http).TranscribeRecipeAudioAsync(new RecipeAudio([1], 1, SourceUrl: null), CancellationToken.None));
    }

    private static OpenAiFoodClient CreateClient(HttpClient http) => new(http, Options.Create(new OpenAiOptions { ApiKey = "unit-test-key" }), NullLogger<OpenAiFoodClient>.Instance);

    [ExcludeFromCodeCoverage]
    private sealed class CanceledAudioHandler : HttpMessageHandler {
        public int Calls { get; private set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Calls++;
            return Task.FromException<HttpResponseMessage>(new OperationCanceledException());
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class AudioHandler(HttpStatusCode status, string response) : HttpMessageHandler {
        public string? Body { get; private set; }
        public string? Url { get; private set; }
        public int Calls { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Calls++;
            Url = request.RequestUri!.AbsoluteUri;
            Body = await request.Content!.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(status) { Content = new StringContent(response, Encoding.UTF8, "application/json") };
        }
    }
}
