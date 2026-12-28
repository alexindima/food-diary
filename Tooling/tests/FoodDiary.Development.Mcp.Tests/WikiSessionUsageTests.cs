using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Development.Mcp.Tools;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
public sealed class WikiSessionUsageTests : IDisposable {
    private const string ThreadId = "00000000-0000-0000-0000-000000000001";
    private const string Tag = "679f9445617093f066e25ac0";
    private readonly string _git = Directory.CreateTempSubdirectory().FullName;

    private string DirectoryPath => Path.Combine(_git, "llm-wiki", "codex-usage");

    public void Dispose() => Directory.Delete(_git, recursive: true);

    [Fact]
    public async Task ParallelRequests_IsolateCacheAttemptsAndPublishOnlyAggregateEvidence() {
        WikiRuntimeTelemetry telemetry = new();
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await using (var usage = new WikiSessionUsage(_git, TimeProvider.System, Guid.NewGuid().ToString())) {
            var meta = new JsonObject { ["threadId"] = ThreadId, ["query"] = "private query" };
            Task<CallToolResult> context = usage.ObserveAsync(Request("get_development_context", meta), async (_, token) => {
                entered.SetResult();
                await release.Task.WaitAsync(TimeSpan.FromSeconds(10), token);
                telemetry.RecordCacheHit();
                return await ToolExecution.RunToolAsync(() => Task.FromResult(new {
                    partialSuccess = true,
                    retrievalAssessment = "low-confidence",
                    path = "Owner.cs",
                    moduleContracts = new { truncated = true },
                }), token);
            }, CancellationToken.None).AsTask();
            await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
            CallToolResult plan = await usage.ObserveAsync(Request("get_test_plan", meta), async (_, token) => {
                telemetry.RecordCacheMiss();
                return await ToolExecution.RunToolAsync<int>(
                    () => throw new DevelopmentMcpException(DevelopmentMcpErrorCodes.Timeout, "private error"), token);
            }, CancellationToken.None);
            release.SetResult();
            Assert.False((await context).IsError);
            Assert.True(plan.IsError);
        }
        string json = await File.ReadAllTextAsync(Assert.Single(Directory.GetFiles(DirectoryPath, "*.json")));
        JsonElement[] rows = [.. JsonSerializer.Deserialize<JsonElement>(json).GetProperty("rows").EnumerateArray()];
        JsonElement search = Assert.Single(rows, row => row["key"]["tool"].GetString() is "get_development_context");
        JsonElement test = Assert.Single(rows, row => row["key"]["tool"].GetString() is "get_test_plan");
        Assert.Multiple(
            () => Assert.DoesNotContain("private", json, StringComparison.Ordinal),
            () => Assert.DoesNotContain("Owner.cs", json, StringComparison.Ordinal),
            () => Assert.DoesNotContain(ThreadId, json, StringComparison.Ordinal),
            () => Assert.Equal(Tag, search["key"]["session"].GetString()),
            () => Assert.Equal("request", search["key"]["source"].GetString()),
            () => Assert.Equal(1, search["partial"].GetInt32()),
            () => Assert.Equal(1, search["truncated"].GetInt32()),
            () => Assert.Equal(1, search["contractsTruncated"].GetInt32()),
            () => Assert.Equal(0, search["flowTruncated"].GetInt32()),
            () => Assert.Equal(0, search["compactContractsFiltered"].GetInt32()),
            () => Assert.Equal(1, search["lowConfidence"].GetInt32()),
            () => Assert.Equal(1, search["cacheHits"].GetInt32()),
            () => Assert.Equal(0, search["cacheMisses"].GetInt32()),
            () => Assert.Equal(0, test["cacheHits"].GetInt32()),
            () => Assert.Equal(1, test["cacheMisses"].GetInt32()),
            () => Assert.Equal(1, test["errors"].GetInt32()),
            () => Assert.Equal(1, test["errorCodes"]["timeout"].GetInt32()),
            () => Assert.False(search.TryGetProperty("errorCodes", out _)),
            () => Assert.Equal(1, test["timeouts"].GetInt32()));
    }

    [Fact]
    public async Task FailedCalls_RecordOneSafeCodeAndPreserveThrownErrors() {
        await using (var usage = new WikiSessionUsage(_git, TimeProvider.System, ThreadId)) {
            foreach (string code in new[] { "snapshot_changed", "snapshot_changed", "invalid_repository_path", "invalid_context_input", "private code" }) {
                await usage.ObserveAsync(Request("get_development_context"), async (_, token) =>
                    await ToolExecution.RunToolAsync<int>(() => throw new DevelopmentMcpException(code, "private error"), token),
                    CancellationToken.None);
            }
            var failure = new InvalidOperationException("private exception");
            await usage.ObserveAsync(Request("get_development_context"), async (_, token) =>
                await ToolExecution.RunToolAsync<int>(() => throw new JsonException("private query"), token), CancellationToken.None);
            Assert.Same(failure, await Assert.ThrowsAsync<InvalidOperationException>(() => usage.ObserveAsync(
                Request("get_development_context"), (_, _) => throw failure, CancellationToken.None).AsTask()));
            using var cancellation = new CancellationTokenSource();
            await cancellation.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => usage.ObserveAsync(
                Request("get_development_context"), (_, token) => ValueTask.FromCanceled<CallToolResult>(token),
                cancellation.Token).AsTask());
        }
        string json = await File.ReadAllTextAsync(Assert.Single(Directory.GetFiles(DirectoryPath, "*.json")));
        JsonElement row = JsonSerializer.Deserialize<JsonElement>(json)["rows"][0];
        JsonElement codes = row["errorCodes"];
        Assert.Multiple(
            () => Assert.DoesNotContain("private", json, StringComparison.Ordinal),
            () => Assert.Equal(8, row["errors"].GetInt32()),
            () => Assert.Equal(2, codes["snapshot_changed"].GetInt32()),
            () => Assert.Equal(1, codes["invalid_context_input"].GetInt32()),
            () => Assert.Equal(1, codes["invalid_repository_path"].GetInt32()),
            () => Assert.Equal(1, codes["cancelled"].GetInt32()),
            () => Assert.Equal(2, codes["unexpected_error"].GetInt32()),
            () => Assert.Equal(1, row["unexpectedErrors"]["json"].GetInt32()),
            () => Assert.Equal(1, row["unexpectedErrors"]["invalid-operation"].GetInt32()),
            () => Assert.Equal(1, codes["other"].GetInt32()));
    }

    [Fact]
    public async Task PartialResults_CountEachFailedComponentOnceWithoutFailingTheCall() {
        await using (var usage = new WikiSessionUsage(_git, TimeProvider.System, ThreadId)) {
            foreach (string reason in new[] { "graph-refresh-timeout", "private reason" }) {
                await usage.ObserveAsync(Request("get_development_context"), async (_, token) =>
                    await ToolExecution.RunToolAsync(() => Task.FromResult(new {
                        partialSuccess = true,
                        contextFallbackReason = reason,
                        componentErrors = new[] { "context-search", "module-contracts", "test-plan", "test-plan", "private part" }
                            .Select(name => new DevelopmentContextComponentError(name, "private code", "private message")),
                    }), token), CancellationToken.None);
            }
        }
        string json = await File.ReadAllTextAsync(Assert.Single(Directory.GetFiles(DirectoryPath, "*.json")));
        JsonElement row = JsonSerializer.Deserialize<JsonElement>(json)["rows"][0];
        JsonElement failures = row["componentFailures"];
        Assert.Multiple(
            () => Assert.DoesNotContain("private", json, StringComparison.Ordinal),
            () => Assert.Equal(0, row["errors"].GetInt32()),
            () => Assert.Equal(2, row["partial"].GetInt32()),
            () => Assert.Equal(1, failures["graph-refresh"].GetInt32()),
            () => Assert.Equal(1, row["graphRefreshErrors"]["timeout"].GetInt32()),
            () => Assert.Equal(1, failures["context-search"].GetInt32()),
            () => Assert.Equal(2, failures["module-contracts"].GetInt32()),
            () => Assert.Equal(2, failures["test-plan"].GetInt32()),
            () => Assert.Equal(2, failures["other"].GetInt32()));
    }

    [Fact]
    public async Task Stages_CountCallsWithEvidenceAndOmitUntrustedKeysAndValues() {
        var telemetry = new WikiRuntimeTelemetry();
        await using (var usage = new WikiSessionUsage(_git, TimeProvider.System, ThreadId)) {
            foreach (int ms in new[] { 3, 7 }) {
                await usage.ObserveAsync(Request("get_development_context"), async (_, token) => {
                    telemetry.RecordCommandStage("test-plan", "snapshot", TimeSpan.FromMilliseconds(ms));
                    telemetry.RecordCommandStage("test-plan", "snapshot", TimeSpan.FromMilliseconds(1));
                    telemetry.RecordCommandStage("context-search", "snapshot-retry", TimeSpan.FromMilliseconds(ms));
                    telemetry.RecordCommandStage("private", "snapshot", TimeSpan.FromMilliseconds(ms));
                    WikiSessionUsage.RecordGraphPhases(JsonSerializer.SerializeToElement(new {
                        phasesMs = new { lockWait = 15, databaseOpen = -1, sourceRows = "private", privateStage = 11, databaseClose = 3600001 },
                    }));
                    return await ToolExecution.RunToolAsync(() => Task.FromResult(new {
                        moduleContracts = new { truncated = true, truncationReasons = new[] { "tests", "tests", "private", "links" } },
                    }), token);
                }, CancellationToken.None);
            }
        }
        string json = await File.ReadAllTextAsync(Assert.Single(Directory.GetFiles(DirectoryPath, "*.json")));
        JsonElement row = JsonSerializer.Deserialize<JsonElement>(json)["rows"][0];
        JsonElement stages = row["stages"];
        Assert.Multiple(
            () => Assert.DoesNotContain("private", json, StringComparison.Ordinal),
            () => Assert.Equal(3, stages.EnumerateObject().Count()),
            () => Assert.Equal(2, stages["snapshot-retry"]["calls"].GetInt32()),
            () => Assert.Equal(10, stages["snapshot-retry"]["totalMs"].GetInt32()),
            () => Assert.Equal(2, stages["plan-snapshot"]["calls"].GetInt32()),
            () => Assert.Equal(12, stages["plan-snapshot"]["totalMs"].GetInt32()),
            () => Assert.Equal(8, stages["plan-snapshot"]["maxMs"].GetInt32()),
            () => Assert.Equal(30, stages["lockWait"]["totalMs"].GetInt32()),
            () => Assert.Equal(2, row["contractLimits"]["tests"].GetInt32()),
            () => Assert.Equal(2, row["contractLimits"]["links"].GetInt32()));
    }

    [Fact]
    public async Task OverlappingFlowAndContractLimits_CountEachCallOnceAndIdentifyCompactFiltering() {
        await using (var usage = new WikiSessionUsage(_git, TimeProvider.System, ThreadId)) {
            foreach (bool filtered in new[] { true, false }) {
                await usage.ObserveAsync(Request("get_development_context"), async (_, token) =>
                    await ToolExecution.RunToolAsync(() => Task.FromResult(new {
                        flowScope = new { truncated = true },
                        moduleContracts = new { truncated = filtered, compactOmittedLinks = filtered ? 3 : 0 },
                    }), token), CancellationToken.None);
            }
        }

        string json = await File.ReadAllTextAsync(Assert.Single(Directory.GetFiles(DirectoryPath, "*.json")));
        JsonElement search = JsonSerializer.Deserialize<JsonElement>(json)["rows"][0];
        Assert.Multiple(
            () => Assert.Equal(2, search["truncated"].GetInt32()),
            () => Assert.Equal(2, search["flowTruncated"].GetInt32()),
            () => Assert.Equal(1, search["contractsTruncated"].GetInt32()),
            () => Assert.Equal(1, search["compactContractsFiltered"].GetInt32()));
    }

    [Fact]
    public async Task ConcurrentWriters_PublishBeforeShutdownAndKeepProcessFallbackDistinct() {
        await using var first = new WikiSessionUsage(_git, TimeProvider.System, ThreadId);
        await using var second = new WikiSessionUsage(_git, TimeProvider.System, threadId: null);
        await Task.WhenAll(RecordAsync(first), RecordAsync(second));
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(10));
        while (!Directory.Exists(DirectoryPath) || Directory.GetFiles(DirectoryPath, "*.json").Length < 2) {
            await Task.Delay(TimeSpan.FromMilliseconds(10), timeout.Token);
        }
        JsonElement[] rows = [.. Directory.GetFiles(DirectoryPath, "*.json")
            .Select(path => JsonSerializer.Deserialize<JsonElement>(File.ReadAllText(path))["rows"][0])];
        JsonElement known = Assert.Single(rows, row => row["key"]["source"].GetString() is "environment");
        JsonElement process = Assert.Single(rows, row => row["key"]["source"].GetString() is "process");
        Assert.Multiple(
            () => Assert.Equal(Tag, known["key"]["session"].GetString()),
            () => Assert.NotEqual(Tag, process["key"]["session"].GetString(), StringComparer.Ordinal),
            () => Assert.All(rows, row => Assert.Equal(1, row["noMatch"].GetInt32())));

        static Task<CallToolResult> RecordAsync(WikiSessionUsage usage) =>
            usage.ObserveAsync(Request("trace_backend_flow"), async (_, token) =>
                await ToolExecution.RunToolAsync(() => Task.FromResult(
                    new { structuredOutput = new { status = "no-match" } }), token), CancellationToken.None).AsTask();
    }

    [Fact]
    public async Task TestPlan_AccumulatesSlowCallsAndExpiresOnlyHistoricalUsageSnapshots() {
        Directory.CreateDirectory(DirectoryPath);
        string old = Path.Combine(DirectoryPath, $"2026-11-17-{Guid.NewGuid():N}.json");
        string retained = Path.Combine(DirectoryPath, $"2026-11-18-{Guid.NewGuid():N}.json");
        string unrelated = Path.Combine(DirectoryPath, "2026-11-17-not-usage.json");
        foreach (string path in new[] { old, retained, unrelated }) {
            await File.WriteAllTextAsync(path, "{}");
        }
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(2026, 12, 17, 0, 0, 0, TimeSpan.Zero));
        clock.TimestampFrequency.Returns(1000L);
        clock.GetTimestamp().Returns(0L, 33000L, 33000L, 33100L);
        await using (var usage = new WikiSessionUsage(_git, clock, threadId: null)) {
            var meta = new JsonObject { ["x-codex-turn-metadata"] = new JsonObject { ["thread_id"] = ThreadId } };
            for (int i = 0; i < 2; i++) {
                await usage.ObserveAsync(Request("get_test_plan", meta), async (_, token) =>
                    await ToolExecution.RunToolAsync(() => Task.FromResult(1), token), CancellationToken.None);
            }
        }
        string log = Assert.Single(Directory.GetFiles(DirectoryPath, "2026-12-17-*.json"));
        JsonElement plan = JsonSerializer.Deserialize<JsonElement>(await File.ReadAllTextAsync(log))["rows"][0];
        Assert.Multiple(
            () => Assert.False(File.Exists(old)),
            () => Assert.True(File.Exists(retained)),
            () => Assert.True(File.Exists(unrelated)),
            () => Assert.Equal(Tag, plan["key"]["session"].GetString()),
            () => Assert.Equal(2, plan["calls"].GetInt32()),
            () => Assert.Equal(33100, plan["totalMs"].GetInt32()),
            () => Assert.Equal(33000, plan["maxMs"].GetInt32()),
            () => Assert.Equal(1, plan["over10s"].GetInt32()));
    }

    [Fact]
    public async Task DiagnosticsAndNonCodexClient_DoNotCreateSessionsFromInheritedEnvironment() {
        await using (var usage = new WikiSessionUsage(_git, TimeProvider.System, ThreadId)) {
            foreach (RequestContext<CallToolRequestParams> request in new[] {
                Request("get_server_status"), Request("get_test_plan", client: "test harness"),
            }) {
                CallToolResult result = await usage.ObserveAsync(request, async (_, token) =>
                    await ToolExecution.RunToolAsync(() => Task.FromResult(1), token), CancellationToken.None);
                Assert.False(result.IsError);
            }
        }
        Assert.False(Directory.Exists(DirectoryPath));
    }

    [Fact]
    public async Task UnwritableDirectory_PreservesOriginalCancellationAndSuccess() {
        await File.WriteAllTextAsync(Path.Combine(_git, "llm-wiki"), "blocked");
        await using var usage = new WikiSessionUsage(_git, TimeProvider.System, ThreadId);
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => usage.ObserveAsync(
            Request("get_test_plan"), (_, token) => ValueTask.FromCanceled<CallToolResult>(token),
            cancellation.Token).AsTask());
        CallToolResult result = await usage.ObserveAsync(Request("get_change_context"), async (_, token) =>
            await ToolExecution.RunToolAsync(() => Task.FromResult(1), token), CancellationToken.None);
        Assert.False(result.IsError);
    }

    private static RequestContext<CallToolRequestParams> Request(
        string tool, JsonObject? meta = null, string client = "codex-mcp-client") {
        McpServer server = Substitute.For<McpServer>();
        server.ClientInfo.Returns(new Implementation { Name = client, Version = "1" });
        return new RequestContext<CallToolRequestParams>(server,
            new JsonRpcRequest { Method = "tools/call", Id = new RequestId(1) },
            new CallToolRequestParams { Name = tool, Meta = meta });
    }
}
