using System.Globalization;
using System.Reflection;
using System.Text.Json;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
[Collection("PowerShell Wiki process")]
public sealed class PowerShellWikiCommandExecutorTests {
    [Theory]
    [InlineData(0, false)]
    [InlineData(8192, false)]
    [InlineData(9000, false)]
    [InlineData(9000, true)]
    public async Task ReadBoundedAsync_ReturnsCompleteOutputAtOrBelowLimit(int length, bool useDefaultLimits) {
        PowerShellWikiCommandExecutor executor = useDefaultLimits
            ? new()
            : new(maxConcurrentCommands: 1, maxOutputCharacters: 9000);
        MethodInfo method = typeof(PowerShellWikiCommandExecutor).GetMethod(
            "ReadBoundedAsync", BindingFlags.Instance | BindingFlags.NonPublic)!;
        string expected = new('я', length);
        using StringReader reader = new(expected);
        var operation = (Task<string>)method.Invoke(executor, [reader, "standard output", CancellationToken.None])!;

        Assert.Equal(expected, await operation);
    }

    [Fact]
    public async Task WriteRequestAsync_PreservesGroupedArgumentsAndLongUnicodeValues() {
        string objective = new('я', 12_000);
        string[] arguments = [
            "-Format", "Json",
            "-Fast",
            "-Objective", objective,
            "-ChangedPath", "каталог/первый файл.cs",
            "-changedpath", "каталог/второй.cs",
            "-Compact",
        ];
        string requestPath = await WriteRequestAsync(arguments);
        try {
            using var document = JsonDocument.Parse(
                await File.ReadAllTextAsync(requestPath));
            JsonElement root = document.RootElement;
            JsonElement values = root.GetProperty("arguments");

            Assert.Multiple(
                () => Assert.Equal(1, root.GetProperty("schemaVersion").GetInt32()),
                () => Assert.Equal(5, values.EnumerateObject().Count()),
                () => Assert.Equal("Json", values.GetProperty("Format").GetString()),
                () => Assert.True(values.GetProperty("Fast").GetBoolean()),
                () => Assert.True(values.GetProperty("Compact").GetBoolean()),
                () => Assert.Equal(objective, values.GetProperty("Objective").GetString()),
                () => Assert.Equal(
                    new[] { "каталог/первый файл.cs", "каталог/второй.cs" },
                    values.GetProperty("ChangedPath").EnumerateArray().Select(value => value.GetString()), StringComparer.Ordinal));
        } finally {
            File.Delete(requestPath);
        }
    }

    [Fact]
    public async Task WriteRequestAsync_EmptyArgumentsCreatesDistinctValidRequestFiles() {
        string firstPath = await WriteRequestAsync([]);
        try {
            string secondPath = await WriteRequestAsync([]);
            try {
                using var document = JsonDocument.Parse(
                    await File.ReadAllTextAsync(secondPath));
                Assert.Multiple(
                    () => Assert.NotEqual(firstPath, secondPath, StringComparer.Ordinal),
                    () => Assert.True(File.Exists(firstPath)),
                    () => Assert.Equal(1, document.RootElement.GetProperty("schemaVersion").GetInt32()),
                    () => Assert.Empty(document.RootElement.GetProperty("arguments").EnumerateObject()));
            } finally {
                File.Delete(secondPath);
            }
        } finally {
            File.Delete(firstPath);
        }
    }

    private static Task<string> WriteRequestAsync(IReadOnlyList<string> arguments) {
        MethodInfo method = typeof(PowerShellWikiCommandExecutor).GetMethod(
            "WriteRequestAsync", BindingFlags.Static | BindingFlags.NonPublic)!;
        return (Task<string>)method.Invoke(null, [arguments, CancellationToken.None])!;
    }

    [PowerShellFact]
    public async Task ExecuteAsync_WhenWikiCommandFails_RecordsFailureAndThrows() {
        WikiRuntimeTelemetry telemetry = new();
        PowerShellWikiCommandExecutor executor = new(telemetry);
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(30));

        DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
            executor.ExecuteAsync("unknown-command-for-coverage", [], timeout.Token));

        Assert.Equal(DevelopmentMcpErrorCodes.WikiCommandFailed, exception.ErrorCode);
        Assert.Equal(1, telemetry.Capture(0).FailedCommands);
    }

    [Fact]
    public async Task ReadBoundedAsync_WhenLimitIsExceeded_Throws() {
        var executor = new PowerShellWikiCommandExecutor(maxConcurrentCommands: 1, maxOutputCharacters: 3);
        MethodInfo method = typeof(PowerShellWikiCommandExecutor).GetMethod(
            "ReadBoundedAsync",
            BindingFlags.Instance | BindingFlags.NonPublic)!;
        var operation = (Task<string>)method.Invoke(
            executor,
            [new StringReader("overflow"), "standard output", CancellationToken.None])!;

        DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() => operation);

        Assert.Equal(DevelopmentMcpErrorCodes.WikiCommandFailed, exception.ErrorCode);
    }

    [Fact]
    public async Task ServerStatus_ReturnsWithoutRunningDeepVerification() {
        var runtimeIdentity = ServerRuntimeIdentity.Capture("startup-head");
        using ChangeSetSnapshotService snapshots = new(TimeProvider.System);
        ServerStatusService service = new(TimeProvider.System, runtimeIdentity, snapshots);
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(10));

        ServerStatus result = await service.GetStatusAsync(timeout.Token);

        Assert.True(result.WikiAvailable);
        Assert.True(new[] { "verified", "unverified", "stale" }.Contains(result.DeepFreshness, StringComparer.Ordinal));
        Assert.Matches("^[a-f0-9]{64}$", result.IndexFingerprint);
        Assert.Equal(result.IndexesMatchWorktree, string.Equals(result.DeepFreshness, "verified", StringComparison.Ordinal));
        Assert.True(new[] { "verified", "unverified", "stale" }.Contains(result.GenerationFreshness, StringComparer.Ordinal));
        Assert.Contains("fingerprint", result.RuntimeGuidance, StringComparison.OrdinalIgnoreCase);
        ServerStatus generatedOnly = result with { IndexFilesPresent = true, IndexesMatchWorktree = false, GenerationFreshness = "verified" };
        Assert.Contains("Generated indexes are current", generatedOnly.IndexGuidance, StringComparison.Ordinal);
        Assert.Contains("wiki.ps1 verify", generatedOnly.IndexGuidance, StringComparison.Ordinal);
        Assert.Equal(Environment.ProcessId, result.RuntimeIdentity.ProcessId);
        Assert.Equal("startup-head", result.RuntimeIdentity.RepositoryHeadAtStartup);
        Assert.False(result.RunningCodeMatchesRepositoryHead);
        Assert.NotEmpty(result.WorktreeFingerprint);
        Assert.Contains(result.Indexes, index => index.Path.EndsWith("runtime-topology.json", StringComparison.Ordinal));
        Assert.Contains(result.Indexes, index => index.Path.EndsWith("sensitive-data-index.json", StringComparison.Ordinal));
        Assert.Contains(result.Indexes, index => index.Path.EndsWith("frontend-index.json", StringComparison.Ordinal));
        Assert.Equal(0, result.RuntimeMetrics.QueryCache.Entries);
        Assert.Equal(0, result.RuntimeMetrics.ActiveCommands);
        Assert.Equal(0, result.RuntimeMetrics.ContextRouting.SampleCount);
        Assert.True(result.RuntimeMetrics.ContextRouting.PersistenceHealthy);
    }

    [PowerShellFact]
    public async Task ExecuteAsync_ReturnsFocusedTestPlan() {
        WikiRuntimeTelemetry telemetry = new();
        PowerShellWikiCommandExecutor executor = new(telemetry);
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(90));

        WikiCommandResult result = await executor.ExecuteAsync(
            "test-plan",
            [
                "-Format",
                "Json",
                "-Fast",
                "-Objective",
                "Verify the FoodDiary Development MCP test plan tool",
                "-ChangedPath",
                "FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs",
            ],
            timeout.Token);

        Assert.StartsWith("{", result.RawOutput, StringComparison.Ordinal);
        WikiRuntimeMetrics metrics = telemetry.Capture(cacheEntries: 0);
        Assert.Collection(
            metrics.CommandStageTimings.OrderBy(timing => timing.Stage, StringComparer.Ordinal),
            timing => AssertStage(timing, "process-round-trip"),
            timing => AssertStage(timing, "queue-wait"),
            timing => AssertStage(timing, "request-serialization"),
            timing => AssertStage(timing, "result-processing"));
    }

    [PowerShellFact]
    public async Task ExecuteAsync_CompactBrief_IgnoresFacadeOnlyNoBaselineFlag() {
        PowerShellWikiCommandExecutor executor = new();
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(60));

        WikiCommandResult result = await executor.ExecuteAsync(
            "brief",
            [
                "-Format", "Json",
                "-Compact",
                "-SkipTestPlan",
                "-NoBaseline",
                "-Objective", "Review the Development MCP Wiki query service",
                "-ProposedPath", "FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs",
            ],
            timeout.Token);

        Assert.StartsWith("{", result.RawOutput, StringComparison.Ordinal);
    }

    [PowerShellFact]
    public async Task ExecuteAsync_UsesRequestFileForLongUnicodeScope() {
        PowerShellWikiCommandExecutor executor = new();
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(60));
        List<string> arguments = ["-Format", "Json", "-Fast", "-Objective", new string('я', 12_000)];
        for (int index = 0; index < 250; index++) {
            arguments.Add("-ChangedPath");
            arguments.Add($"FoodDiary.Web.Client/src/app/измерения/компонент-{index.ToString(CultureInfo.InvariantCulture)}.ts");
        }

        WikiCommandResult result = await executor.ExecuteAsync(
            "test-plan",
            arguments,
            timeout.Token);

        Assert.StartsWith("{", result.RawOutput, StringComparison.Ordinal);
    }

    private static void AssertStage(WikiCommandStageTiming timing, string expectedStage) {
        Assert.Equal("test-plan", timing.Command);
        Assert.Equal(expectedStage, timing.Stage);
        Assert.Equal(1, timing.Samples);
        Assert.True(timing.MaximumMilliseconds >= 0);
    }
}
