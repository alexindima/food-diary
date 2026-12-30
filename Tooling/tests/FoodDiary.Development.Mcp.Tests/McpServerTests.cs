using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using System.Diagnostics;
using System.Text.Json;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
[Collection("PowerShell Wiki process")]
public sealed class McpServerTests {
    [Fact]
    public async Task DevelopmentContext_BindsEitherSearchFieldAndRejectsEmptyRequests() {
        var configuration = CodexMcpTestConfiguration.LoadForCheckout(FindRepositoryRoot(), usePortableLauncher: true);
        var transport = new StdioClientTransport(configuration.CreateTransportOptions("FoodDiary context binding test"));
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(40));
        await using McpClient client = await McpClient.CreateAsync(transport, cancellationToken: timeout.Token);

        // Stop at path validation so the protocol test never needs a populated graph.
        foreach (string field in new[] { "intent", "query" }) {
            CallToolResult result = await client.CallToolAsync("get_development_context",
                new Dictionary<string, object?>(StringComparer.Ordinal) {
                    [field] = "RecipeServingSearch",
                    ["navigationOnly"] = true,
                    ["plannedPath"] = "../outside.cs",
                }, cancellationToken: timeout.Token);
            Assert.True(result.IsError);
            Assert.NotNull(result.StructuredContent);
            Assert.Equal(DevelopmentMcpErrorCodes.InvalidRepositoryPath,
                result.StructuredContent.Value.GetProperty("errorCode").GetString());
        }
        CallToolResult empty = await client.CallToolAsync("get_development_context",
            new Dictionary<string, object?>(StringComparer.Ordinal), cancellationToken: timeout.Token);
        Assert.True(empty.IsError);
        Assert.NotNull(empty.StructuredContent);
        Assert.Equal(DevelopmentMcpErrorCodes.InvalidContextInput,
            empty.StructuredContent.Value.GetProperty("errorCode").GetString());
    }

    [PowerShellFact]
    public async Task ConfiguredServer_CompactBackendTracePreservesBackendCandidates() {
        var configuration = CodexMcpTestConfiguration.LoadForCheckout(FindRepositoryRoot());
        var transport = new StdioClientTransport(configuration.CreateTransportOptions("FoodDiary trace usefulness test"));
        using CancellationTokenSource timeout = new(TimeSpan.FromMinutes(2));
        await using McpClient client = await McpClient.CreateAsync(transport, cancellationToken: timeout.Token);
        CallToolResult result = await client.CallToolAsync(
            "trace_backend_flow",
            new Dictionary<string, object?>(StringComparer.Ordinal) { ["query"] = "StartFasting" },
            cancellationToken: timeout.Token);
        Assert.False(result.IsError, JsonSerializer.Serialize(result));
        string payload = JsonSerializer.Serialize(result.StructuredContent);
        Assert.Contains("StartFastingCommand", payload, StringComparison.Ordinal);
        Assert.DoesNotContain("fasting-controls.ts", payload, StringComparison.Ordinal);
        var stopwatch = Stopwatch.StartNew();
        CallToolResult noMatch = await client.CallToolAsync(
            "trace_backend_flow",
            new Dictionary<string, object?>(StringComparer.Ordinal) { ["query"] = "ZzUnimplementedQuantumDiary92841" },
            cancellationToken: timeout.Token);
        stopwatch.Stop();
        Assert.False(noMatch.IsError, JsonSerializer.Serialize(noMatch));
        Assert.Contains("no-match", JsonSerializer.Serialize(noMatch.StructuredContent), StringComparison.Ordinal);
        Assert.Contains("No matching indexed symbol", Assert.IsType<TextContentBlock>(Assert.Single(noMatch.Content)).Text, StringComparison.Ordinal);
        Assert.True(stopwatch.Elapsed < TimeSpan.FromSeconds(20), $"Exact no-match took {stopwatch.Elapsed}.");
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ConfiguredServer_ListsExpectedToolsAndAccurateWriteAnnotations(bool usePortableLauncher) {
        string repositoryRoot = FindRepositoryRoot();
        var configuration = CodexMcpTestConfiguration.LoadForCheckout(repositoryRoot, usePortableLauncher);
        Assert.Equal(Path.GetFullPath(repositoryRoot), configuration.WorkingDirectory);
        if (usePortableLauncher) {
            Assert.False(configuration.UsesConfiguredLauncher);
        }

        var transport = new StdioClientTransport(configuration.CreateTransportOptions("FoodDiary Development MCP test"));
        using CancellationTokenSource connectionTimeout = new(TimeSpan.FromSeconds(30));
        await using McpClient client = await McpClient.CreateAsync(
            transport,
            cancellationToken: connectionTimeout.Token);

        IList<McpClientTool> tools = await client.ListToolsAsync(
            cancellationToken: connectionTimeout.Token);

        string[] expected = ["cancel_task_check", "collect_task_runtime_diagnostics", "get_change_context", "get_development_context", "get_next_task_action", "get_server_status", "get_task_diagnostics", "get_test_plan", "trace_backend_flow", "verify_task"];
        string[] actual = [.. tools
            .Select(tool => tool.Name)
            .Order(StringComparer.Ordinal)];
        Assert.True(expected.SequenceEqual(actual, StringComparer.Ordinal));
        Assert.True(expected.SequenceEqual(
            configuration.EnabledTools.Order(StringComparer.Ordinal),
            StringComparer.Ordinal));
        Assert.False(configuration.Required);
        Assert.Equal(
            [
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                "scripts\\Start-FoodDiaryDevelopmentMcp.ps1",
                "-BuildMode",
                "--build-if-stale",
            ],
            configuration.ConfiguredArguments);
        if (configuration.UsesConfiguredLauncher) {
            Assert.Equal(configuration.ConfiguredArguments, configuration.Arguments);
        } else {
            Assert.Equal("dotnet", configuration.Command);
            string assemblyArgument = Assert.Single(configuration.Arguments);
            Assert.EndsWith("FoodDiary.Development.Mcp.dll", assemblyArgument, StringComparison.Ordinal);
        }
        Assert.All(tools, tool => Assert.Equal(tool.Name is not ("verify_task" or "cancel_task_check" or "collect_task_runtime_diagnostics"), tool.ProtocolTool.Annotations?.ReadOnlyHint));
        Assert.Contains(
            "includeDetailedContext",
            tools.Single(tool => string.Equals(tool.Name, "get_change_context", StringComparison.Ordinal)).ProtocolTool.InputSchema.ToString(),
            StringComparison.Ordinal);
        Assert.Contains("Use these tools first", client.ServerInstructions, StringComparison.Ordinal);

        using CancellationTokenSource toolTimeout = new(TimeSpan.FromMinutes(2));
        CallToolResult result = await client.CallToolAsync(
            "get_server_status",
            cancellationToken: toolTimeout.Token);

        Assert.False(result.IsError is true, JsonSerializer.Serialize(result));
        Assert.NotNull(result.StructuredContent);
        Assert.Contains(
            "repositoryRoot",
            result.StructuredContent.Value.ToString(),
            StringComparison.OrdinalIgnoreCase);
        Assert.Contains(
            "runtimeIdentity",
            result.StructuredContent.Value.ToString(),
            StringComparison.OrdinalIgnoreCase);
        Assert.Contains(
            "repositoryHeadAtStartup",
            result.StructuredContent.Value.ToString(),
            StringComparison.OrdinalIgnoreCase);
        JsonElement status = result.StructuredContent.Value.GetProperty("data");
        Assert.Equal(
            configuration.UsesConfiguredLauncher,
            status.GetProperty("runningCodeIncludesWorktreeChanges").GetBoolean());
        Assert.Equal(
            Path.GetFullPath(repositoryRoot),
            Path.GetFullPath(status.GetProperty("repositoryRoot").GetString()!),
            ignoreCase: true);
    }

    [Fact]
    public async Task ConfiguredServer_SupportsConcurrentClientsAndStatusCalls() {
        string repositoryRoot = FindRepositoryRoot();
        var configuration = CodexMcpTestConfiguration.LoadForCheckout(repositoryRoot);
        string sessionRoot = Path.Combine(Path.GetTempPath(), "fooddiary-development-mcp");
        string[] sessionsBefore = Directory.Exists(sessionRoot)
            ? [.. Directory.GetDirectories(sessionRoot).Select(Path.GetFileName).OfType<string>()]
            : [];

        CallToolResult[] results = await Task.WhenAll(
            CallStatusAsync(configuration, "FoodDiary MCP concurrent client 1"),
            CallStatusAsync(configuration, "FoodDiary MCP concurrent client 2"));

        Assert.All(results, result => {
            Assert.NotEqual(true, result.IsError);
            Assert.NotNull(result.StructuredContent);
            Assert.Contains(
                "repositoryRoot",
                result.StructuredContent.Value.ToString(),
                StringComparison.OrdinalIgnoreCase);
            Assert.Equal(Path.GetFullPath(repositoryRoot),
                Path.GetFullPath(result.StructuredContent.Value.GetProperty("data").GetProperty("repositoryRoot").GetString()!),
                ignoreCase: true);
        });
        string[] newSessions = Directory.Exists(sessionRoot)
            ? [.. Directory.GetDirectories(sessionRoot)
                .Select(Path.GetFileName)
                .OfType<string>()
                .Except(sessionsBefore, StringComparer.OrdinalIgnoreCase)]
            : [];
        Assert.DoesNotContain(newSessions, name => name.Length == 32);
        Assert.True(
            newSessions.Count(name => name.Length == 64) <= 1,
            $"Concurrent clients created multiple content-addressed runtimes: {string.Join(", ", newSessions)}");
    }

    [PowerShellFact]
    public async Task ConfiguredServer_AggregatesContextWithoutLockingBuildOutput() {
        string repositoryRoot = FindRepositoryRoot();
        using CancellationTokenSource preparationTimeout = new(TimeSpan.FromMinutes(2));
        ProcessResult graphBuild = await RunProcessAsync(
            "node",
            [".llm-wiki/tools/code-graph.mjs", "build"],
            repositoryRoot,
            preparationTimeout.Token);
        Assert.True(graphBuild.ExitCode == 0, graphBuild.Output);

        var configuration = CodexMcpTestConfiguration.LoadForCheckout(repositoryRoot);
        var transport = new StdioClientTransport(configuration.CreateTransportOptions("FoodDiary MCP aggregate test"));
        using CancellationTokenSource timeout = new(TimeSpan.FromSeconds(90));
        await using McpClient client = await McpClient.CreateAsync(
            transport,
            cancellationToken: timeout.Token);

        var stopwatch = Stopwatch.StartNew();
        CallToolResult result = await client.CallToolAsync(
            "get_development_context",
            new Dictionary<string, object?>(StringComparer.Ordinal) {
                ["intent"] = "Improve FoodDiary Development MCP latency",
                ["query"] = "WikiQueryService GetDevelopmentContextAsync",
            },
            cancellationToken: timeout.Token);
        stopwatch.Stop();

        Assert.False(result.IsError is true, JsonSerializer.Serialize(result));
        Assert.NotNull(result.StructuredContent);
        Assert.Contains(
            "snapshotFingerprint",
            result.StructuredContent.Value.ToString(),
            StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(
            "rawOutput",
            result.StructuredContent.Value.ToString(),
            StringComparison.OrdinalIgnoreCase);
        Assert.True(stopwatch.Elapsed < TimeSpan.FromSeconds(60), $"Aggregate context took {stopwatch.Elapsed}.");

        // CI restores into an isolated artifacts path; this normal-output rebuild
        // must restore its own assets while still honoring the package lock files.
        ProcessResult build = await RunProcessAsync(
            "dotnet",
            ["build", "FoodDiary.Development.Mcp/FoodDiary.Development.Mcp.csproj", "-p:RestoreLockedMode=true"],
            repositoryRoot,
            timeout.Token);
        Assert.True(build.ExitCode == 0, build.Output);
    }

    [PowerShellFact]
    public async Task ConfiguredServer_ExecutesEveryContextToolWithDetailedRawOutput() {
        string repositoryRoot = FindRepositoryRoot();
        var configuration = CodexMcpTestConfiguration.LoadForCheckout(repositoryRoot);
        var transport = new StdioClientTransport(configuration.CreateTransportOptions("FoodDiary MCP detailed tools test"));
        using CancellationTokenSource timeout = new(TimeSpan.FromMinutes(3));
        await using McpClient client = await McpClient.CreateAsync(
            transport,
            cancellationToken: timeout.Token);

        var commonFlags = new Dictionary<string, object?>(StringComparer.Ordinal) {
            ["includeDetailedContext"] = true,
            ["includeRawOutput"] = true,
        };
        CallToolResult changeContext = await client.CallToolAsync(
            "get_change_context",
            new Dictionary<string, object?>(commonFlags, StringComparer.Ordinal) {
                ["intent"] = "Verify detailed MCP tool coverage",
                ["plannedPath"] = "FoodDiary.Development.Mcp/Tools/WikiTools.cs",
            },
            cancellationToken: timeout.Token);
        CallToolResult trace = await client.CallToolAsync(
            "trace_backend_flow",
            new Dictionary<string, object?>(commonFlags, StringComparer.Ordinal) {
                ["query"] = "WikiQueryService GetDevelopmentContextAsync",
            },
            cancellationToken: timeout.Token);
        CallToolResult testPlan = await client.CallToolAsync(
            "get_test_plan",
            new Dictionary<string, object?>(commonFlags, StringComparer.Ordinal) {
                ["intent"] = "Verify detailed MCP tool coverage",
                ["plannedPaths"] = new[] { "FoodDiary.Development.Mcp/Tools/WikiTools.cs" },
                ["changedPaths"] = new[] { "FoodDiary.Development.Mcp/Tools/WikiTools.cs" },
            },
            cancellationToken: timeout.Token);
        CallToolResult developmentContext = await client.CallToolAsync(
            "get_development_context",
            new Dictionary<string, object?>(commonFlags, StringComparer.Ordinal) {
                ["intent"] = "Verify detailed MCP tool coverage",
                ["query"] = "WikiQueryService GetDevelopmentContextAsync",
                ["plannedPath"] = "FoodDiary.Development.Mcp/Tools/WikiTools.cs",
            },
            cancellationToken: timeout.Token);

        Assert.All([changeContext, trace, testPlan, developmentContext], result => {
            Assert.False(result.IsError is true, JsonSerializer.Serialize(result));
            Assert.NotNull(result.StructuredContent);
            Assert.Contains("rawOutput", result.StructuredContent.Value.GetRawText(), StringComparison.OrdinalIgnoreCase);
        });
    }

    [PowerShellFact]
    public async Task ConfiguredServer_ReturnsCompactChangeContextByDefault() {
        string repositoryRoot = FindRepositoryRoot();
        var configuration = CodexMcpTestConfiguration.LoadForCheckout(repositoryRoot);
        var transport = new StdioClientTransport(configuration.CreateTransportOptions("FoodDiary MCP compact context test"));
        using CancellationTokenSource timeout = new(TimeSpan.FromMinutes(2));
        await using McpClient client = await McpClient.CreateAsync(
            transport,
            cancellationToken: timeout.Token);

        var arguments = new Dictionary<string, object?>(StringComparer.Ordinal) {
            ["intent"] = "Summarize the current FoodDiary measurement display changes",
            ["plannedPath"] = "FoodDiary.Web.Client/src/app",
        };
        CallToolResult result = await client.CallToolAsync(
            "get_change_context",
            arguments,
            cancellationToken: timeout.Token);
        var cachedStopwatch = Stopwatch.StartNew();
        CallToolResult cachedResult = await client.CallToolAsync(
            "get_change_context",
            arguments,
            cancellationToken: timeout.Token);
        cachedStopwatch.Stop();

        Assert.False(result.IsError is true, JsonSerializer.Serialize(result));
        Assert.False(cachedResult.IsError is true, JsonSerializer.Serialize(cachedResult));
        Assert.True(
            cachedStopwatch.Elapsed < TimeSpan.FromSeconds(2),
            $"Cached change context took {cachedStopwatch.Elapsed}.");
        JsonElement structuredContent = result.StructuredContent!.Value;
        JsonElement data = structuredContent.GetProperty("data");
        JsonElement summary = data.GetProperty("structuredOutput");
        Assert.True(summary.GetProperty("compact").GetBoolean());
        Assert.False(summary.TryGetProperty("rolloutPlan", out _));
        Assert.True(structuredContent.GetRawText().Length < 30_000);

        CallToolResult statusResult = await client.CallToolAsync(
            "get_server_status",
            cancellationToken: timeout.Token);
        JsonElement runtimeMetrics = statusResult.StructuredContent!.Value["data"]
            ["runtimeMetrics"];
        Assert.True(runtimeMetrics["queryCache"]["hits"].GetInt64() >= 1);
        Assert.True(runtimeMetrics["queryCache"]["entries"].GetInt32() >= 1);
        Assert.True(runtimeMetrics.GetProperty("completedCommands").GetInt64() >= 1);
        Assert.Contains(runtimeMetrics.GetProperty("commandTimings").EnumerateArray(), timing =>
            string.Equals(timing.GetProperty("command").GetString(), "brief", StringComparison.Ordinal));
        JsonElement contextRouting = runtimeMetrics.GetProperty("contextRouting");
        Assert.True(contextRouting.GetProperty("sampleCount").GetInt32() >= 0);
        Assert.True(contextRouting.GetProperty("retentionLimit").GetInt32() >= 1000);
        Assert.True(contextRouting.GetProperty("persistenceHealthy").GetBoolean());
    }

    private static async Task<CallToolResult> CallStatusAsync(
        CodexMcpTestConfiguration configuration,
        string name) {
        var transport = new StdioClientTransport(configuration.CreateTransportOptions(name));
        using CancellationTokenSource timeout = new(TimeSpan.FromMinutes(2));
        await using McpClient client = await McpClient.CreateAsync(
            transport,
            cancellationToken: timeout.Token);
        return await client.CallToolAsync(
            "get_server_status",
            cancellationToken: timeout.Token);
    }

    private static async Task<ProcessResult> RunProcessAsync(
        string fileName,
        IReadOnlyList<string> arguments,
        string workingDirectory,
        CancellationToken cancellationToken) {
        using Process process = new() {
            StartInfo = new ProcessStartInfo {
                FileName = fileName,
                WorkingDirectory = workingDirectory,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            },
        };
        foreach (string argument in arguments) {
            process.StartInfo.ArgumentList.Add(argument);
        }

        process.Start();
        Task<string> standardOutput = process.StandardOutput.ReadToEndAsync(cancellationToken);
        Task<string> standardError = process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken);
        return new ProcessResult(
            process.ExitCode,
            string.Join(Environment.NewLine, await standardOutput, await standardError));
    }

    private static string FindRepositoryRoot() {
        DirectoryInfo? directory = new(AppContext.BaseDirectory);
        while (directory is not null) {
            if (File.Exists(Path.Combine(directory.FullName, ".llm-wiki", "wiki.ps1"))) {
                return directory.FullName;
            }

            directory = directory.Parent;
        }

        throw new InvalidOperationException("Repository root was not found from the test output directory.");
    }
}
