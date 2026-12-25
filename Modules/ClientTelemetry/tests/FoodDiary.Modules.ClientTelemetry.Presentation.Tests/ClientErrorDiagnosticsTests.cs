using System.Text.Json;
using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs;
using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Requests;
using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Results;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Modules.ClientTelemetry.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientErrorDiagnosticsTests {
    private const string Build = "81dc3b2304e329c7a8c941a80d90b3cc2fecc1d7";

    [Fact]
    public async Task ProcessAsync_WithClientError_PreservesOnlySafeReasonAndStackCoordinatesAsync() {
        ClientTelemetryLogHttpRequest request = ErrorRequest() with {
            Message = "Cannot read properties of undefined (reading 'private@example.test')",
            Stack = """
                TypeError: private@example.test Bearer private-token
                    at privateFunction (https://user:password@example.test/main-UMQYNK4F.js?token=private-token:12:34)
                    at https://example.test/chunk-ABCD2345.js:56:78
                    at privateFunction (file:///home/private-user/private-file.js:1:2)
                    at https://example.test/private-file.js:3:4
                """,
            Details = JsonSerializer.SerializeToElement(new { token = "private-token" }),
        };

        RecordingLogger logger = await ProcessAsync(request);

        Assert.Multiple(
            () => Assert.Equal("TypeError", logger.Fields.GetValueOrDefault("ErrorType")),
            () => Assert.Equal("property_read", logger.Fields.GetValueOrDefault("ErrorReason")),
            () => Assert.Equal("main-UMQYNK4F.js:12:34 | chunk-ABCD2345.js:56:78", logger.Fields.GetValueOrDefault("ErrorStack")),
            () => Assert.Equal(Build, logger.Fields.GetValueOrDefault("BuildVersion")),
            () => Assert.DoesNotContain("private", logger.AllValues, StringComparison.Ordinal),
            () => Assert.DoesNotContain("password", logger.AllValues, StringComparison.Ordinal),
            () => Assert.DoesNotContain("https", logger.AllValues, StringComparison.Ordinal),
            () => Assert.DoesNotContain("\n", logger.Message, StringComparison.Ordinal));
    }

    private static ClientTelemetryLogHttpRequest ErrorRequest() => new(
        "client_error", "global-error", "error", DateTime.UtcNow.ToString("O"), BuildVersion: Build);

    [Theory]
    [InlineData("NG0203: private@example.test", "RuntimeError: private@example.test", "RuntimeError", "NG0203", "angular_runtime")]
    [InlineData("Error: NG05104: Bearer secret", "Error: secret", "Error", "NG05104", "angular_runtime")]
    [InlineData("Cannot set properties of null (setting 'secret')", "TypeError: secret", "TypeError", null, "property_write")]
    [InlineData("Failed to fetch dynamically imported module: https://example.test/?token=secret", "TypeError: secret", "TypeError", null, "dynamic_import")]
    [InlineData("customer-message NG0203", "customer-error", "unknown", null, "unknown")]
    [InlineData(null, null, "unknown", null, "unknown")]
    public async Task ProcessAsync_WithKnownOrUnknownCause_UsesClosedVocabularyAsync(
        string? message, string? stack, string expectedType, string? expectedCode, string expectedReason) {
        RecordingLogger logger = await ProcessAsync(ErrorRequest() with { Message = message, Stack = stack });

        Assert.Multiple(
            () => Assert.Equal(expectedType, logger.Fields.GetValueOrDefault("ErrorType")),
            () => Assert.Equal(expectedCode, logger.Fields.GetValueOrDefault("ErrorCode")),
            () => Assert.Equal(expectedReason, logger.Fields.GetValueOrDefault("ErrorReason")),
            () => Assert.Null(logger.Fields.GetValueOrDefault("ErrorStack")),
            () => Assert.DoesNotContain("secret", logger.AllValues, StringComparison.Ordinal),
            () => Assert.DoesNotContain("customer", logger.AllValues, StringComparison.Ordinal),
            () => Assert.DoesNotContain("private@example", logger.AllValues, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("    at fn (/main-UMQYNK4F.js:1:234)", "main-UMQYNK4F.js:1:234")]
    [InlineData("privateFunction@https://example.test/chunk-ABCD2345.js:5:6", "chunk-ABCD2345.js:5:6")]
    [InlineData("fn@/polyfills-ABCD2345.js#private:5:6", "polyfills-ABCD2345.js:5:6")]
    [InlineData(" at fn (https://example.test/scripts-ABCD2345.js:9999999:999999999)", "scripts-ABCD2345.js:9999999:999999999")]
    [InlineData("at fn (https://example.test/main-UMQYNK4F.js:0:1)", null)]
    [InlineData("at fn (https://example.test/main-UMQYNK4F.js:10000000:1)", null)]
    [InlineData("at fn (https://example.test/main-UMQYNK4F.js:1:1000000000)", null)]
    [InlineData("at fn (https://example.test/private-file.js:1:2)", null)]
    [InlineData("at fn (https://example.test/xmain-UMQYNK4F.js:1:2)", null)]
    [InlineData("at fn (https://example.test/main-private8.js:1:2)", null)]
    [InlineData("at fn (file:///home/private-user/main-UMQYNK4F.js:1:2)", null)]
    [InlineData("at fn (chrome-extension://private/main-UMQYNK4F.js:1:2)", null)]
    [InlineData("private@example.test Bearer private-token", null)]
    public async Task ProcessAsync_WithStackFormats_PublishesOnlySupportedCoordinatesAsync(string stack, string? expected) {
        RecordingLogger logger = await ProcessAsync(ErrorRequest() with { Stack = stack });

        Assert.Multiple(
            () => Assert.Equal(expected, logger.Fields.GetValueOrDefault("ErrorStack")),
            () => Assert.DoesNotContain("private", logger.AllValues, StringComparison.Ordinal),
            () => Assert.DoesNotContain("example.test", logger.AllValues, StringComparison.Ordinal));
    }

    [Fact]
    public async Task ProcessAsync_WithLongStack_CapsFramesAndNeverLeaksTrailingTextAsync() {
        const string frame = "at /main-UMQYNK4F.js:1:2\n";
        RecordingLogger logger = await ProcessAsync(ErrorRequest() with {
            Stack = string.Concat(Enumerable.Repeat(frame, 50)) + "private-token",
        });
        string stack = Assert.IsType<string>(logger.Fields.GetValueOrDefault("ErrorStack"));

        Assert.Multiple(
            () => Assert.Equal(8, stack.Split(" | ", StringSplitOptions.None).Length),
            () => Assert.DoesNotContain("private-token", logger.AllValues, StringComparison.Ordinal));
    }

    [Fact]
    public async Task ProcessAsync_WithCoordinatesPastInputLimit_DropsThemAsync() {
        RecordingLogger logger = await ProcessAsync(ErrorRequest() with {
            Stack = new string('x', 1024) + "\nat /main-UMQYNK4F.js:1:2",
        });

        Assert.Null(logger.Fields.GetValueOrDefault("ErrorStack"));
    }

    [Theory]
    [InlineData("81DC3B2304E329C7A8C941A80D90B3CC2FECC1D7", Build)]
    [InlineData("private@example.test", null)]
    [InlineData("build?token=private-token", null)]
    [InlineData("81dc3b2", null)]
    [InlineData(null, null)]
    public async Task ProcessAsync_WithUntrustedBuild_OnlyRetainsFullRevisionAsync(string? build, string? expected) {
        RecordingLogger logger = await ProcessAsync(ErrorRequest() with { BuildVersion = build });

        Assert.Multiple(
            () => Assert.Equal(expected, logger.Fields.GetValueOrDefault("BuildVersion")),
            () => Assert.Equal(expected, logger.Fields.GetValueOrDefault("ClientTelemetryBuildVersion")),
            () => Assert.DoesNotContain("private", logger.AllValues, StringComparison.Ordinal));
    }

    [Fact]
    public async Task ProcessAsync_WithNonErrorEvent_DoesNotPublishExceptionDiagnosticsAsync() {
        RecordingLogger logger = await ProcessAsync(ErrorRequest() with {
            Category = "http_request",
            Name = "api.request",
            Level = "info",
            Message = "NG0203: secret",
            Stack = "TypeError: secret\n at /main-UMQYNK4F.js:1:2",
        });

        Assert.Multiple(
            () => Assert.Null(logger.Fields.GetValueOrDefault("ErrorType")),
            () => Assert.Null(logger.Fields.GetValueOrDefault("ErrorCode")),
            () => Assert.Null(logger.Fields.GetValueOrDefault("ErrorReason")),
            () => Assert.Null(logger.Fields.GetValueOrDefault("ErrorStack")),
            () => Assert.DoesNotContain("secret", logger.AllValues, StringComparison.Ordinal),
            () => Assert.StartsWith("Client telemetry event http_request/api.request. Outcome=", logger.Message, StringComparison.Ordinal));
    }

    private static async Task<RecordingLogger> ProcessAsync(ClientTelemetryLogHttpRequest request) {
        var logger = new RecordingLogger();
        var processor = new ClientTelemetryHttpProcessor(SubstituteSender.Create(Result.Success()), logger);
        Result result = await processor.ProcessAsync(request, hasAuthenticatedUser: false, CancellationToken.None);
        Assert.True(result.IsSuccess);
        return logger;
    }

    private sealed class RecordingLogger : ILogger<LogsController> {
        public Dictionary<string, object?> Fields { get; } = [with(StringComparer.Ordinal)];
        public string Message { get; private set; } = string.Empty;
        public string AllValues => Message + string.Join(' ', Fields.Values);

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull {
            Record(state);
            return null;
        }

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state,
            Exception? exception, Func<TState, Exception?, string> formatter) {
            Record(state);
            Message = formatter(state, exception);
        }

        private void Record<TState>(TState state) {
            if (state is IEnumerable<KeyValuePair<string, object?>> fields) {
                foreach (KeyValuePair<string, object?> field in fields) {
                    Fields[field.Key] = field.Value;
                }
            }
        }
    }
}
