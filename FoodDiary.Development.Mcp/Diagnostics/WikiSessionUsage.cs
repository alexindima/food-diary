using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using FoodDiary.Development.Mcp.Protocol;
using Microsoft.Data.Sqlite;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Development.Mcp.Diagnostics;

// Counts calls at the MCP boundary. Evaluation runners and internal Wiki commands
// must not inflate the number of user lookups.
internal sealed class WikiSessionUsage : IAsyncDisposable {
    private const int RetentionDays = 30;
    private static readonly AsyncLocal<Attempts?> Current = new();
    private readonly string _directory;
    private readonly TimeProvider _clock;
    private readonly string? _environmentSession;
    private readonly string _writerId = Guid.NewGuid().ToString("N");
    private readonly Channel<Sample> _pending = Channel.CreateBounded<Sample>(new BoundedChannelOptions(1024) {
        SingleReader = true,
    });
    private readonly Task _writer;
    private long _dropped;

    internal WikiSessionUsage(string commonGitDirectory, TimeProvider clock, string? threadId) {
        _directory = Path.Combine(commonGitDirectory, "llm-wiki", "codex-usage");
        _clock = clock;
        _environmentSession = SessionTag(threadId);
        _writer = PublishAsync();
    }

    internal static void RecordCacheAttempt(bool hit) {
        if (Current.Value is not { } attempts) { return; }
        if (hit) { Interlocked.Increment(ref attempts.Hits); } else { Interlocked.Increment(ref attempts.Misses); }
    }

    internal static void RecordUnexpected(Exception exception) {
        if (Current.Value is not { } attempts) { return; }
        attempts.Unexpected = exception switch {
            SqliteException => "sqlite",
            JsonException => "json",
            IOException => "io",
            UnauthorizedAccessException => "access",
            ArgumentException => "argument",
            InvalidOperationException => "invalid-operation",
            TimeoutException => "timeout",
            OperationCanceledException => "cancellation",
            _ => "other",
        };
    }

    internal static void RecordStage(string command, string stage, TimeSpan duration) {
        if (Current.Value is not { } attempts) { return; }
        string? name = (command, stage) switch {
            ("test-plan", "snapshot") => "plan-snapshot",
            ("test-plan", "cache-wait") => "plan-cache-wait",
            ("test-plan", "queue-wait") => "plan-queue",
            ("test-plan", "process-round-trip") => "plan-process",
            ("graph-build", "queue-wait") => "graph-queue",
            ("graph-build", "process-round-trip") => "graph-process",
            ("context-search", "graph-wait") => "graph-wait",
            ("context-search", "snapshot-retry") => "snapshot-retry",
            ("context-search", "in-process-sqlite" or "in-process-sqlite-batch") => "sqlite-search",
            _ => null,
        };
        if (name is not null) { attempts.AddStage(name, duration.TotalMilliseconds); }
    }

    internal static void RecordGraphPhases(JsonElement? output) {
        if (Current.Value is not { } attempts || output is not { ValueKind: JsonValueKind.Object } result ||
            !result.TryGetProperty("phasesMs", out JsonElement phases) || phases.ValueKind != JsonValueKind.Object) { return; }
        foreach (JsonProperty phase in phases.EnumerateObject()) {
            if (phase.Name is "lockWait" or "databaseOpen" or "sourceSnapshot" or "inventoryAndIndexInputs" or
                "catalogPrefetch" or "sourceInventory" or "preWriteSnapshot" or "typescriptExtraction" or
                "queryProjections" or "compiledIndexes" or "contextDocumentation" or "csharpExtraction" or
                "sourceRows" or "contextSearch" or "buildSummary" or "finalSourceSnapshot" or "ownershipValidation" or
                "publicationMetadata" or "transactionCommit" or "fingerprintPublication" or "databaseClose" &&
                phase.Value.ValueKind == JsonValueKind.Number && phase.Value.TryGetDouble(out double ms)) {
                attempts.AddStage(phase.Name, ms);
            }
        }
    }

    internal async ValueTask<CallToolResult> ObserveAsync(
        RequestContext<CallToolRequestParams> context,
        McpRequestHandler<CallToolRequestParams, CallToolResult> next,
        CancellationToken cancellationToken) {
        string? tool = context.Params?.Name;
        if (tool is not ("get_change_context" or "get_development_context" or "trace_backend_flow" or "get_test_plan") ||
            Session(context.Params?.Meta, context.Server.ClientInfo?.Name) is not { } session) {
            return await next(context, cancellationToken);
        }

        long started = _clock.GetTimestamp();
        Attempts? previous = Current.Value;
        var attempts = new Attempts();
        Current.Value = attempts;
        CallToolResult? result = null;
        string? exceptionCode = null;
        try {
            result = await next(context, cancellationToken);
            return result;
        } catch (Exception exception) {
            exceptionCode = exception switch {
                DevelopmentMcpException failure => NormalizeError(failure.ErrorCode),
                OperationCanceledException when cancellationToken.IsCancellationRequested => DevelopmentMcpErrorCodes.Cancelled,
                TimeoutException => DevelopmentMcpErrorCodes.Timeout,
                _ => DevelopmentMcpErrorCodes.Unexpected,
            };
            if (exceptionCode is DevelopmentMcpErrorCodes.Unexpected) { RecordUnexpected(exception); }
            throw;
        } finally {
            Current.Value = previous;
            Sample sample = Measure(new Key(session.Tag, session.Source, tool), result, attempts,
                _clock.GetElapsedTime(started), exceptionCode);
            if (!_pending.Writer.TryWrite(sample)) { Interlocked.Increment(ref _dropped); }
        }
    }

    public async ValueTask DisposeAsync() {
        _pending.Writer.TryComplete();
        await _writer;
    }

    private (string Tag, string Source)? Session(JsonObject? meta, string? client) {
        static string? Tag(JsonNode? node) =>
            node is JsonValue value && value.TryGetValue(out string? id) ? SessionTag(id) : null;
        string? tag = Tag(meta?["threadId"]) ??
            Tag((meta?["x-codex-turn-metadata"] as JsonObject)?["thread_id"]);
        if (tag is not null) { return (tag, "request"); }
        // Standalone diagnostics and test clients can inherit the shell's thread ID.
        if (client?.StartsWith("codex", StringComparison.OrdinalIgnoreCase) is not true) { return null; }
        return _environmentSession is null ? (_writerId[..24], "process") : (_environmentSession, "environment");
    }

    private static string? SessionTag(string? value) =>
        Guid.TryParseExact(value, "D", out Guid id) && id != Guid.Empty
            ? Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"fooddiary-wiki:{id:D}")))[..24]
            : null;

    // Project only fixed categories before queueing. Never retain a result,
    // arguments, exception, path, client name or request metadata.
    private static string NormalizeError(string? code) => code switch {
        DevelopmentMcpErrorCodes.RepositoryNotFound or DevelopmentMcpErrorCodes.WikiUnavailable or
        DevelopmentMcpErrorCodes.WikiCommandFailed or DevelopmentMcpErrorCodes.IndexStale or
        DevelopmentMcpErrorCodes.ContextSearchUnavailable or DevelopmentMcpErrorCodes.TestPlanScopeRequired or
        DevelopmentMcpErrorCodes.InvalidRepositoryPath or DevelopmentMcpErrorCodes.SnapshotChanged or
        DevelopmentMcpErrorCodes.InvalidContextInput or
        DevelopmentMcpErrorCodes.InvalidRevisionRange or DevelopmentMcpErrorCodes.Timeout or
        DevelopmentMcpErrorCodes.Cancelled or DevelopmentMcpErrorCodes.Unexpected or
        DevelopmentMcpErrorCodes.TaskUnavailable => code,
        _ => "other",
    };

    private static Sample Measure(Key key, CallToolResult? result, Attempts attempts, TimeSpan elapsed, string? exceptionCode) {
        static JsonElement Field(JsonElement item, string field) =>
            item.ValueKind == JsonValueKind.Object && item.TryGetProperty(field, out JsonElement value) ? value : default;
        static string? Text(JsonElement item, string field) =>
            Field(item, field) is { ValueKind: JsonValueKind.String } value ? value.GetString() : null;
        JsonElement payload = result?.StructuredContent ?? default;
        JsonElement data = Field(payload, "data");
        JsonElement contracts = Field(data, "moduleContracts");
        string? code = result is null ? exceptionCode ?? "other" : null;
        if (result is not null && (result.IsError is true || Field(payload, "success").ValueKind == JsonValueKind.False)) {
            code = NormalizeError(Text(payload, "errorCode"));
        }
        bool partial = Field(data, "partialSuccess").ValueKind == JsonValueKind.True;
        string[] components = [];
        string? graphError = null;
        if (partial && Field(data, "componentErrors") is { ValueKind: JsonValueKind.Array } errors) {
            string? reason = Text(data, "contextFallbackReason");
            const string prefix = "graph-refresh-";
            bool graphFailed = reason?.StartsWith(prefix, StringComparison.Ordinal) is true;
            components = [.. errors.EnumerateArray().Select(error => Text(error, "component") switch {
                "context-search" when graphFailed => "graph-refresh",
                string name when name is "context-search" or "flow-scope" or "module-contracts" or "brief" or "test-plan" => name,
                _ => "other",
            }).Distinct(StringComparer.Ordinal)];
            if (components.Contains("graph-refresh", StringComparer.Ordinal)) { graphError = NormalizeError(reason![prefix.Length..]); }
        }
        bool limited = Field(contracts, "truncated").ValueKind == JsonValueKind.True;
        string[] limits = limited && Field(contracts, "truncationReasons") is { ValueKind: JsonValueKind.Array } reasons
            ? [.. reasons.EnumerateArray().Select(value => value.ValueKind == JsonValueKind.String ? value.GetString() : null)
                .OfType<string>().Where(value => value is "seeds" or "bridges" or "links" or "consumers" or "implementations" or
                    "owner-references" or "tests" or "handler-tests" or "transaction-calls" or "generated-clients" or "compact")
                .Distinct(StringComparer.Ordinal)]
            : [];
        string? assessment = Text(data, "retrievalAssessment");
        return new Sample(key, (long)elapsed.TotalMilliseconds, attempts.Hits, attempts.Misses,
            code, partial, components,
            assessment is "unavailable", assessment is "low-confidence", assessment is "ambiguous",
            Text(Field(data, "structuredOutput"), "status") is "no-match",
            Field(Field(data, "flowScope"), "truncated").ValueKind == JsonValueKind.True,
            limited,
            Field(contracts, "compactOmittedLinks") is { ValueKind: JsonValueKind.Number } omitted &&
                omitted.TryGetInt32(out int count) && count > 0, limits, graphError,
            code is DevelopmentMcpErrorCodes.Unexpected ? attempts.Unexpected : null, attempts.TakeStages());
    }

    private async Task PublishAsync() {
        DateOnly date = default;
        long dropped = 0;
        Dictionary<Key, Counters> totals = [];
        while (await _pending.Reader.WaitToReadAsync()) {
            var today = DateOnly.FromDateTime(_clock.GetUtcNow().UtcDateTime);
            bool newDay = date != today;
            if (newDay) {
                dropped = 0;
                date = today;
                totals.Clear();
            }
            for (int i = 0; i < 1024 && _pending.Reader.TryRead(out Sample sample); i++) {
                if (!totals.TryGetValue(sample.Key, out Counters? counts)) {
                    if (totals.Count >= 256) {
                        dropped++;
                        continue;
                    }
                    counts = new Counters(sample.Key);
                    totals.Add(sample.Key, counts);
                }
                counts.Add(sample);
            }
            dropped += Interlocked.Exchange(ref _dropped, 0);
            try {
                Directory.CreateDirectory(_directory);
                // Each process replaces only its own snapshot. Readers combine
                // independent writers, including those in linked worktrees.
                string path = Path.Combine(_directory, FormattableString.Invariant($"{date:yyyy-MM-dd}-{_writerId}.json"));
                string temp = path + $".{Guid.NewGuid():N}.tmp";
                byte[] snapshot = JsonSerializer.SerializeToUtf8Bytes(new {
                    schemaVersion = 1,
                    dropped,
                    rows = totals.Values,
                }, JsonSerializerOptions.Web);
                try {
                    await File.WriteAllBytesAsync(temp, snapshot);
                    File.Move(temp, path, overwrite: true);
                } finally {
                    if (File.Exists(temp)) { File.Delete(temp); }
                }
                if (newDay) { Prune(today); }
            } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException) {
                // An unavailable local log cannot turn a successful tool into a failure.
                // The next call republishes the full aggregate.
            }
        }
    }

    private void Prune(DateOnly today) {
        foreach (string file in Directory.EnumerateFiles(_directory, "*.json")) {
            string name = Path.GetFileNameWithoutExtension(file);
            if (name.Length == 43 && name[10] == '-' && Guid.TryParseExact(name.AsSpan(11), "N", out _) &&
                DateOnly.TryParseExact(name.AsSpan(0, 10), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly day) &&
                today.DayNumber - day.DayNumber >= RetentionDays) {
                File.Delete(file);
            }
        }
    }

    private sealed class Attempts {
        public int Hits;
        public int Misses;
        public string? Unexpected;
        private readonly Lock _gate = new();
        private Dictionary<string, long>? _stages;

        public void AddStage(string name, double ms) {
            if (ms is not (>= 0 and <= 3600000)) { return; }
            lock (_gate) {
                _stages ??= [with(StringComparer.Ordinal)];
                _stages[name] = _stages.GetValueOrDefault(name) + (long)Math.Round(ms, MidpointRounding.AwayFromZero);
            }
        }

        public Dictionary<string, long>? TakeStages() {
            lock (_gate) {
                Dictionary<string, long>? stages = _stages;
                _stages = null;
                return stages;
            }
        }
    }

    private readonly record struct Key(string Session, string Source, string Tool);
    private readonly record struct Sample(Key Key, long Milliseconds, int Hits, int Misses,
        string? ErrorCode, bool Partial, string[] FailedComponents, bool Unavailable, bool LowConfidence,
        bool Ambiguous, bool NoMatch, bool FlowTruncated, bool ContractsTruncated, bool CompactContractsFiltered,
        string[] Limits, string? GraphError, string? Unexpected, Dictionary<string, long>? Stages);

    private sealed class Stage {
        public long Calls { get; private set; }
        public long TotalMs { get; private set; }
        public long MaxMs { get; private set; }

        public void Add(long ms) {
            Calls++;
            TotalMs += ms;
            MaxMs = Math.Max(MaxMs, ms);
        }
    }

    private sealed class Counters(Key key) {
        public Key Key { get; } = key;
        public long Calls { get; private set; }
        public long Errors { get; private set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string, long>? ErrorCodes { get; private set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string, long>? ComponentFailures { get; private set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string, long>? GraphRefreshErrors { get; private set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string, long>? UnexpectedErrors { get; private set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string, long>? ContractLimits { get; private set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public Dictionary<string, Stage>? Stages { get; private set; }
        public long Cancelled { get; private set; }
        public long Timeouts { get; private set; }
        public long TotalMs { get; private set; }
        public long MaxMs { get; private set; }
        [JsonPropertyName("over10s")]
        public long CallsOver10Seconds { get; private set; }
        public long CacheHits { get; private set; }
        public long CacheMisses { get; private set; }
        public long Partial { get; private set; }
        public long Unavailable { get; private set; }
        public long LowConfidence { get; private set; }
        public long Ambiguous { get; private set; }
        public long NoMatch { get; private set; }
        public long Truncated { get; private set; }
        public long FlowTruncated { get; private set; }
        public long ContractsTruncated { get; private set; }
        public long CompactContractsFiltered { get; private set; }

        public void Add(Sample sample) {
            Calls++;
            TotalMs += sample.Milliseconds;
            MaxMs = Math.Max(MaxMs, sample.Milliseconds);
            CacheHits += sample.Hits;
            CacheMisses += sample.Misses;
            if (sample.Milliseconds > 10000) { CallsOver10Seconds++; }
            if (sample.ErrorCode is { } code) {
                Errors++;
                ErrorCodes ??= [with(StringComparer.Ordinal)];
                ErrorCodes[code] = ErrorCodes.GetValueOrDefault(code) + 1;
                if (code is DevelopmentMcpErrorCodes.Cancelled) { Cancelled++; }
                if (code is DevelopmentMcpErrorCodes.Timeout) { Timeouts++; }
            }
            foreach (string component in sample.FailedComponents) {
                ComponentFailures ??= [with(StringComparer.Ordinal)];
                ComponentFailures[component] = ComponentFailures.GetValueOrDefault(component) + 1;
            }
            if (sample.Partial) { Partial++; }
            if (sample.Unavailable) { Unavailable++; }
            if (sample.LowConfidence) { LowConfidence++; }
            if (sample.Ambiguous) { Ambiguous++; }
            if (sample.NoMatch) { NoMatch++; }
            if (sample.FlowTruncated || sample.ContractsTruncated) { Truncated++; }
            if (sample.FlowTruncated) { FlowTruncated++; }
            if (sample.ContractsTruncated) { ContractsTruncated++; }
            if (sample.CompactContractsFiltered) { CompactContractsFiltered++; }
            if (sample.GraphError is { } error) {
                GraphRefreshErrors ??= [with(StringComparer.Ordinal)];
                GraphRefreshErrors[error] = GraphRefreshErrors.GetValueOrDefault(error) + 1;
            }
            if (sample.Unexpected is { } family) {
                UnexpectedErrors ??= [with(StringComparer.Ordinal)];
                UnexpectedErrors[family] = UnexpectedErrors.GetValueOrDefault(family) + 1;
            }
            foreach (string limit in sample.Limits) {
                ContractLimits ??= [with(StringComparer.Ordinal)];
                ContractLimits[limit] = ContractLimits.GetValueOrDefault(limit) + 1;
            }
            if (sample.Stages is not null) {
                Stages ??= [with(StringComparer.Ordinal)];
                foreach ((string name, long ms) in sample.Stages) {
                    if (!Stages.TryGetValue(name, out Stage? stage)) { Stages[name] = stage = new Stage(); }
                    stage.Add(ms);
                }
            }
        }
    }
}
