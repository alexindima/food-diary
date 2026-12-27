using System.Diagnostics;
using System.Globalization;
using System.Net;
using FoodDiary.Integrations.Http.Http;
using FoodDiary.Integrations.Http.Services;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

public sealed partial class OpenAiFoodClient {
    // One instance per POST. Finish before sleeping so backoff is not counted as HTTP latency.
    private sealed class AttemptLog(ILogger logger, TimeProvider clock, string operation, string model, string stage,
        Guid id, int attempt, CancellationToken caller) : IDisposable {
        private readonly long _started = clock.GetTimestamp();
        private int _status;
        private string? _requestId;
        private bool _recorded;
        public string? Failure { get; set; }
        public AiTokenUsage? Usage { get; set; }
        public long? Count { get; set; }

        public void Observe(HttpResponseMessage response) {
            _status = (int)response.StatusCode;
            if (response.Headers.TryGetValues("x-request-id", out IEnumerable<string>? values) &&
                values.FirstOrDefault() is { Length: > 0 and <= 100 } value &&
                value.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-')) {
                _requestId = value;
            }
            Failure = response.StatusCode switch {
                HttpStatusCode.TooManyRequests => "rate_limited",
                HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden => "authorization",
                HttpStatusCode.RequestTimeout => "timeout",
                >= HttpStatusCode.InternalServerError => "provider_error",
                _ when !response.IsSuccessStatusCode => "rejected",
                _ => null,
            };
        }

        public void Dispose() => Record(retry: null);

        public void Record(TimeSpan? retry) {
            if (_recorded) {
                return;
            }
            _recorded = true;
            double ms = clock.GetElapsedTime(_started).TotalMilliseconds;
            string fallback = caller.IsCancellationRequested ? "canceled" : "transport";
            string outcome = Failure ?? (_status != 0 ? "success" : fallback);
            var tags = new TagList {
                { "fooddiary.ai.provider", "openai" }, { "fooddiary.ai.operation", operation },
                { "fooddiary.ai.stage", stage }, { "fooddiary.ai.model", model },
                { "fooddiary.ai.status", _status.ToString(CultureInfo.InvariantCulture) },
                { "fooddiary.ai.outcome", outcome }, { "fooddiary.ai.retry", attempt > 1 ? "yes" : "no" },
            };
            IntegrationsTelemetry.AiHttpAttempts.Add(1, tags);
            IntegrationsTelemetry.AiHttpDuration.Record(ms, tags);
            if (Usage is { } usage) {
                RecordTokens("input", usage.InputTokens);
                RecordTokens("output", usage.OutputTokens);
            }
            logger.LogInformation("AI HTTP {OperationId} {Operation} {Stage} attempt={Attempt} status={Status} code={Code} " +
                "durationMs={DurationMs} model={Model} input={InputTokens} output={OutputTokens} retryMs={RetryMs} providerRequest={ProviderRequestId}",
                id, operation, stage, attempt, _status, outcome, ms, model, Count ?? Usage?.InputTokens, Usage?.OutputTokens,
                retry?.TotalMilliseconds, _requestId);
        }

        private void RecordTokens(string type, long count) {
            var tags = new TagList {
                { "fooddiary.ai.operation", operation }, { "fooddiary.ai.model", model },
                { "fooddiary.ai.token_type", type }, { "fooddiary.ai.access", AiOperationContext.Current?.Trial == true ? "trial" : "premium" },
            };
            IntegrationsTelemetry.AiTokenCounter.Add(count, tags);
        }
    }

    private static bool BalanceExhausted(string body) =>
        OpenAiErrorMetadata.Read(body).Code is "insufficient_quota" or "billing_hard_limit_reached";

    private static async Task<bool> BalanceExhaustedAsync(HttpResponseMessage response, CancellationToken token) {
        if (response.StatusCode != HttpStatusCode.TooManyRequests) {
            return false;
        }
        try {
            string body = await BoundedHttpContentReader.ReadAsStringAsync(response.Content, 16384,
                BoundedHttpContentReader.DefaultReadTimeout, token);
            return BalanceExhausted(body);
        } catch (Exception ex) when (ex is InvalidDataException or TimeoutException or IOException or HttpRequestException) {
            return false;
        }
    }
}
