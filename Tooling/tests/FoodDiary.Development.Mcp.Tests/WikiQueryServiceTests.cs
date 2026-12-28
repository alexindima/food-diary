using System.Text.Json;
using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
public sealed partial class WikiQueryServiceTests {
    private readonly IWikiCommandExecutor _executor = Substitute.For<IWikiCommandExecutor>();
    private readonly IChangeSetSnapshotService _snapshots = Substitute.For<IChangeSetSnapshotService>();

    public WikiQueryServiceTests() {
        ChangeSetSnapshot snapshot = new(
            "abc123",
            "snapshot-hash",
            ["FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs"],
            DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
    }

    [Fact]
    public async Task GetChangeContextAsync_PassesIntentAndPlannedPathAsSeparateArguments() {
        WikiQueryService service = new(_executor, _snapshots);
        CancellationToken cancellationToken = new();

        await service.GetChangeContextAsync(
            "Add MCP; Write-Error must stay data",
            "FoodDiary.Development.Mcp",
            compact: true,
            cancellationToken);

        await _executor.Received(1).ExecuteAsync(
            "brief",
            Arg.Is<IReadOnlyList<string>>(arguments =>
                arguments.SequenceEqual(new[] {
                    "-Format",
                    "Json",
                    "-Objective",
                    "Add MCP; Write-Error must stay data",
                    "-Compact",
                    "-ProposedPath",
                    "FoodDiary.Development.Mcp",
                    "-ChangedPath",
                    "FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs",
                })),
            cancellationToken);
    }

    [Fact]
    public async Task TraceBackendFlowAsync_RejectsBlankQuery() {
        WikiQueryService service = new(_executor, _snapshots);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            service.TraceBackendFlowAsync(" ", CancellationToken.None));
    }

    [Fact]
    public async Task TraceBackendFlowAsync_CoalescesConcurrentMissesAndAllowsWaiterCancellation() {
        _snapshots.GetAsync(Arg.Any<CancellationToken>()).Returns(
            new ChangeSetSnapshot("abc123", "snapshot-hash", [], DateTimeOffset.UtcNow));
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var completion = new TaskCompletionSource<WikiCommandResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        _executor.ExecuteAsync("trace", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                started.TrySetResult();
                return completion.Task;
            });
        WikiQueryService service = new(_executor, _snapshots);
        Task<WikiCommandResult> first = service.TraceBackendFlowAsync("GetUser", CancellationToken.None);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(10));
        using var cancellation = new CancellationTokenSource();
        Task<WikiCommandResult> cancelled = service.TraceBackendFlowAsync("GetUser", cancellation.Token);
        Task<WikiCommandResult> second = service.TraceBackendFlowAsync("GetUser", CancellationToken.None);
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => cancelled);
        WikiCommandResult expected = CreateResult("trace", []);
        completion.SetResult(expected);
        Assert.Same(expected, await first);
        Assert.Same(expected, await second);
        await _executor.Received(1).ExecuteAsync("trace", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetTestPlanAsync_UsesCurrentChangeSetWhenQueryIsMissing() {
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            intent: null,
            plannedPaths: null,
            changedPaths: null,
            executedChecks: null,
            CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.SequenceEqual(new[] {
                "-Format",
                "Json",
                "-BaseRef",
                "abc123",
                "-ChangedPath",
                "FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs",
            })),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetTestPlanAsync_PreservesPlannedPathsAlongsideCurrentChanges() {
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            intent: "Change measurement presentation",
            plannedPaths: ["FoodDiary.Web.Client/src/app/features/weight-history"],
            changedPaths: null,
            executedChecks: null,
            CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.SequenceEqual(new[] {
                "-Format",
                "Json",
                "-Objective",
                "Change measurement presentation",
                "-NoBaseline",
                "-ProposedPath",
                "FoodDiary.Web.Client/src/app/features/weight-history",
            })),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetTestPlanAsync_ForwardsExecutedChecksAsRequestScopedEvidence() {
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            intent: null,
            plannedPaths: null,
            changedPaths: ["FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs"],
            executedChecks: ["dotnet test Tooling/tests/FoodDiary.Development.Mcp.Tests/FoodDiary.Development.Mcp.Tests.csproj"],
            cancellationToken: CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.Contains("-ExecutedCheck", StringComparer.Ordinal) &&
                arguments.Contains("dotnet test Tooling/tests/FoodDiary.Development.Mcp.Tests/FoodDiary.Development.Mcp.Tests.csproj", StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_RunsAllQueriesAgainstOneSnapshot() {
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change a backend flow",
            "SomeCommand",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.Equal("snapshot-hash", result.SnapshotFingerprint);
        await _snapshots.Received(2).GetAsync(
            Arg.Any<IReadOnlyList<string>?>(),
            CancellationToken.None);
        await _snapshots.Received(1).RefreshAsync(
            Arg.Any<IReadOnlyList<string>?>(),
            CancellationToken.None);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.SequenceEqual(new[] {
                "-Format",
                "Json",
                "-Fast",
                "-Objective",
                "Change a backend flow",
                "-NoBaseline",
                "-ProposedPath",
                "FoodDiary.Modules.Users.Application",
            })),
            CancellationToken.None);
        await _executor.Received(1).ExecuteAsync(
            "brief",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.Contains(
                "-SkipTestPlan",
                StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_UsesFreshSqlContextAsPrimaryScope() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult sqlContext = new(
            "sqlite-derived",
            "in-process-microsoft-data-sqlite",
            Ready: true,
            IndexedDocuments: 20_000,
            Fingerprint: "fts-fingerprint",
            UpdatedAtUtc: "2026-08-21T00:00:00Z",
            ChangeSetFingerprint: "snapshot-hash",
            GitHead: "abc123",
            Fresh: true,
            QueryTerms: ["user", "privacy"],
            Candidates: [new WikiContextSearchCandidate(
                1,
                "FoodDiary.Web.Api/Extensions/TelemetryPrivacyProcessor.cs",
                "code",
                "csharp",
                100,
                -1,
                ["ranking policy web-api-intent"])],
            QueryDurationMilliseconds: 12.5);
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(sqlContext);
        WikiRuntimeTelemetry telemetry = new();
        WikiQueryService service = new(
            _executor,
            _snapshots,
            queryCache: null,
            contextSearch,
            telemetry);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Protect telemetry",
            "strip user identity from web API telemetry logs",
            "FoodDiary.Web.Api/Extensions",
            CancellationToken.None);

        Assert.Same(sqlContext, result.SqlContextSearch);
        Assert.Equal("sqlite", result.ContextRetrievalSource);
        Assert.Null(result.ContextFallbackReason);
        Assert.Contains(
            sqlContext.Candidates[0].Path,
            result.ExpandedScopePaths,
            StringComparer.OrdinalIgnoreCase);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
        await contextSearch.Received(1).SearchAsync(
            query: "strip user identity from web API telemetry logs",
            limit: 20,
            changeType: "Api",
            module: null,
            scopePaths: Arg.Is<IReadOnlyList<string>>(paths => paths.SequenceEqual(
                new[] { "FoodDiary.Web.Api/Extensions" },
                StringComparer.OrdinalIgnoreCase)),
            cancellationToken: CancellationToken.None,
            expectedChangeSetFingerprint: "snapshot-hash");
        WikiCommandStageTiming timing = Assert.Single(
            telemetry.Capture(0).CommandStageTimings,
            item => string.Equals(item.Command, "context-routing", StringComparison.Ordinal));
        Assert.Equal("sqlite-primary", timing.Stage);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ConcurrentQueriesRefreshOnceAndWaitersCanCancel() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var build = new TaskCompletionSource<WikiCommandResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                started.TrySetResult();
                return build.Task;
            });
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(call => build.Task.IsCompletedSuccessfully
                ? CreateSqlContext(ready: true, fresh: true) with { QueryTerms = [call.ArgAt<string>(0)] }
                : CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch"));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search);
        Task<DevelopmentContext> NavigateAsync(string query, CancellationToken token) =>
            service.GetDevelopmentContextAsync("follow calls", query, plannedPath: null, baseRevision: null, headRevision: null,
                navigationOnly: true, token);
        Task<DevelopmentContext> first = NavigateAsync("Meal", CancellationToken.None);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(10));
        using var cancellation = new CancellationTokenSource();
        Task<DevelopmentContext> cancelled = NavigateAsync("Images", cancellation.Token);
        Task<DevelopmentContext> second = NavigateAsync("Product", CancellationToken.None);
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => cancelled);
        build.SetResult(CreateResult("graph-build", []));
        Assert.Equal(["Meal"], (await first).SqlContextSearch!.QueryTerms);
        Assert.Equal(["Product"], (await second).SqlContextSearch!.QueryTerms);
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_WaitersCanReadBeforeThePublisherFinishesItsOwnSearch() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        var build = new TaskCompletionSource<WikiCommandResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        var reader = new TaskCompletionSource<WikiContextSearchResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(build.Task);
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(call => {
                if (!build.Task.IsCompletedSuccessfully) {
                    return Task.FromResult(CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch"));
                }
                string query = call.ArgAt<string>(0);
                if (string.Equals(query, "Meals", StringComparison.Ordinal)) {
                    started.TrySetResult();
                    return reader.Task;
                }
                return Task.FromResult(CreateSqlContext(ready: true, fresh: true) with { QueryTerms = [query] });
            });
        var telemetry = new WikiRuntimeTelemetry();
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search, telemetry: telemetry);
        Task<DevelopmentContext> NavigateAsync(string query) =>
            service.GetDevelopmentContextAsync("follow calls", query, plannedPath: null, baseRevision: null, headRevision: null,
                navigationOnly: true, CancellationToken.None);
        Task<DevelopmentContext> publisher = NavigateAsync("Meals");
        Task<DevelopmentContext> waiter = NavigateAsync("Products");
        build.SetResult(CreateResult("graph-build", []));
        try {
            await started.Task.WaitAsync(TimeSpan.FromSeconds(5));
            DevelopmentContext result = await waiter.WaitAsync(TimeSpan.FromSeconds(5));
            Assert.Equal(["Products"], result.SqlContextSearch!.QueryTerms);
            Assert.False(publisher.IsCompleted);
            Assert.Equal(2, Assert.Single(telemetry.Capture(0).CommandStageTimings,
                timing => string.Equals(timing.Stage, "graph-wait", StringComparison.Ordinal)).Samples);
        } finally {
            reader.TrySetResult(CreateSqlContext(ready: true, fresh: true));
            await publisher;
        }
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_RecoversWhenTheWorkspaceAdvancesAfterPublication() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        ChangeSetSnapshot advanced = new("abc123", "after-save", ["Modules/Meals/Meal.cs"], DateTimeOffset.UtcNow);
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>()).Returns(advanced);
        WikiContextSearchResult stale = CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch");
        WikiContextSearchResult current = CreateSqlContext(ready: true, fresh: true) with { ChangeSetFingerprint = advanced.Fingerprint };
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(stale with { ChangeSetFingerprint = "older" }, stale, current);
        WikiCommandResult Published(string fingerprint) => CreateResult("graph-build", []) with {
            StructuredOutput = JsonSerializer.SerializeToElement(new { changeSetFingerprint = fingerprint }),
        };
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(Published("snapshot-hash"), Published(advanced.Fingerprint));

        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search);
        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "follow meal", "Meal", plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None);

        Assert.Equal("sqlite", result.ContextRetrievalSource);
        Assert.Same(current, result.SqlContextSearch);
        await _executor.Received(2).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
        await search.Received(2).SearchAsync("Meal", Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), advanced.Fingerprint);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_WaitersAlsoCheckForContinuingEditsBeforeRebuilding() {
        var build = new TaskCompletionSource<WikiCommandResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        var reading = new TaskCompletionSource<ChangeSetSnapshot>(TaskCreationOptions.RunContinuationsAsynchronously);
        var first = new ChangeSetSnapshot("abc123", "save-one", ["Modules/Meals/Meal.cs"], DateTimeOffset.UtcNow);
        ChangeSetSnapshot second = first with { Fingerprint = "save-two" };
        int reads = 0;
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>()).Returns(_ => {
            int read = Interlocked.Increment(ref reads);
            if (read == 2) { reading.SetResult(first); }
            return read <= 2 ? reading.Task : Task.FromResult(second);
        });
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch"));
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(build.Task);
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search);
        Task<DevelopmentContext> NavigateAsync(string query) => service.GetDevelopmentContextAsync(
            "Inspect", query, plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None);
        Task<DevelopmentContext> writer = NavigateAsync("Meal");
        Task<DevelopmentContext> waiter = NavigateAsync("Product");
        build.SetResult(CreateResult("graph-build", []) with {
            StructuredOutput = JsonSerializer.SerializeToElement(new { changeSetFingerprint = "snapshot-hash" }),
        });
        foreach (Task<DevelopmentContext> call in new[] { writer, waiter }) {
            DevelopmentMcpException error = await Assert.ThrowsAsync<DevelopmentMcpException>(() => call.WaitAsync(TimeSpan.FromSeconds(10)));
            Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, error.ErrorCode);
        }
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_DoesNotRebuildAgainWhileEditsContinue() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        ChangeSetSnapshot first = new("abc123", "save-one", ["Modules/Meals/Meal.cs"], DateTimeOffset.UtcNow);
        ChangeSetSnapshot second = first with { Fingerprint = "save-two" };
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>()).Returns(first, second);
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch"));
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(CreateResult("graph-build", []) with {
                StructuredOutput = JsonSerializer.SerializeToElement(new { changeSetFingerprint = "snapshot-hash" }),
            });
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search);
        await Assert.ThrowsAsync<DevelopmentMcpException>(() => service.GetDevelopmentContextAsync(
            "follow meal", "Meal", plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None));
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_RebuildsStaleSqlIndexBeforeUsingIt() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult stale = CreateSqlContext(
            ready: false,
            fresh: false,
            unavailableReason: "snapshot-mismatch");
        WikiContextSearchResult fresh = CreateSqlContext(ready: true, fresh: true);
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(stale, fresh);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Protect telemetry",
            "strip user identity from web API telemetry logs",
            "FoodDiary.Web.Api/Extensions",
            CancellationToken.None);

        Assert.Equal("sqlite", result.ContextRetrievalSource);
        Assert.Same(fresh, result.SqlContextSearch);
        await _executor.Received(1).ExecuteAsync(
            "graph-build",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.SequenceEqual(new[] { "-Format", "Json", "-IfStale" })),
            CancellationToken.None);
        await contextSearch.Received(2).SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            "snapshot-hash");
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("sqlite-error-11")]
    [InlineData("sqlite-error-26")]
    [InlineData("typescript-projection-incomplete")]
    public async Task GetDevelopmentContextAsync_RebuildsDamagedOrIncompleteSqlIndexBeforeUsingIt(
        string unavailableReason) {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult corrupt = CreateSqlContext(
            ready: false,
            fresh: false,
            unavailableReason);
        WikiContextSearchResult fresh = CreateSqlContext(ready: true, fresh: true);
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(corrupt, fresh);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change user flow",
            "update user",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.Equal("sqlite", result.ContextRetrievalSource);
        Assert.Same(fresh, result.SqlContextSearch);
        await _executor.Received(1).ExecuteAsync(
            "graph-build",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ReportsLockedSqlIndexWithoutAutomaticTrace() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult locked = CreateSqlContext(
            ready: false,
            fresh: false,
            unavailableReason: "sqlite-error-5");
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(locked);
        WikiRuntimeTelemetry telemetry = new();
        WikiQueryService service = new(
            _executor,
            _snapshots,
            contextSearch: contextSearch,
            telemetry: telemetry);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change user flow",
            "update user",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.Equal("unavailable", result.ContextRetrievalSource);
        Assert.Equal("sqlite-error-5", result.ContextFallbackReason);
        Assert.Null(result.BackendTrace);
        Assert.True(result.PartialSuccess);
        Assert.Contains(result.ComponentErrors, error =>
            string.Equals(error.ErrorCode, DevelopmentMcpErrorCodes.ContextSearchUnavailable, StringComparison.Ordinal) &&
            error.Message.Contains("locked", StringComparison.OrdinalIgnoreCase));
        WikiCommandStageTiming route = Assert.Single(
            telemetry.Capture(0).CommandStageTimings,
            item => string.Equals(item.Command, "context-routing", StringComparison.Ordinal));
        Assert.Equal("sqlite-unavailable", route.Stage);
        await _executor.DidNotReceive().ExecuteAsync(
            "graph-build",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ReportsRecoveryWhenRebuiltIndexIsStillStale() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult stale = CreateSqlContext(
            ready: false,
            fresh: false,
            unavailableReason: "snapshot-mismatch");
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(stale);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change user flow",
            "update user",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.Equal("unavailable", result.ContextRetrievalSource);
        Assert.Equal("snapshot-mismatch", result.ContextFallbackReason);
        Assert.Equal(["FoodDiary.Modules.Users.Application"], result.ExpandedScopePaths);
        Assert.Contains(result.ComponentErrors, error =>
            string.Equals(error.ErrorCode, DevelopmentMcpErrorCodes.ContextSearchUnavailable, StringComparison.Ordinal) &&
            error.Message.Contains("worktree", StringComparison.OrdinalIgnoreCase));
        await _executor.Received(1).ExecuteAsync(
            "graph-build",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Theory]
    [InlineData("snapshot-hash", null, true)]
    [InlineData("other-snapshot", null, false)]
    [InlineData("snapshot-hash", "Modules/Users/Application/PrimaryHandler.cs", false)]
    public async Task GetDevelopmentContextAsync_OnlyReusesMatchingGraphForFastPlans(
        string fingerprint, string? plannedPath, bool shouldReuse) {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult result = CreateSqlContext(ready: true, fresh: true) with {
            ChangeSetFingerprint = fingerprint,
        };
        search.SearchAsync(
            Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>()).Returns(result);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search);

        await service.GetDevelopmentContextAsync("Protect telemetry", "privacy", plannedPath, CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(args =>
                args.Contains("-Fast", StringComparer.Ordinal) == (plannedPath == null) &&
                args.Contains("-SkipRefresh", StringComparer.Ordinal) == shouldReuse),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_RejectsSqlResultWhenAnyWorktreePathChanges() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult fresh = CreateSqlContext(ready: true, fresh: true);
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(fresh);
        ChangeSetSnapshot initial = new(
            "abc123",
            "snapshot-hash",
            ["FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs"],
            DateTimeOffset.UtcNow);
        ChangeSetSnapshot changed = initial with {
            Fingerprint = "changed-outside-selected-scope",
            ChangedPaths = ["docs/unrelated.md"],
        };
        _snapshots.RefreshAsync(
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>()).Returns(initial, changed);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
            service.GetDevelopmentContextAsync(
                "Protect telemetry",
                "strip user identity from web API telemetry logs",
                "FoodDiary.Web.Api/Extensions",
                CancellationToken.None));

        Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, exception.ErrorCode);
        Assert.Contains("complete worktree", exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_RejectsResultWhenSnapshotChangesDuringComponents() {
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(new ChangeSetSnapshot(
            "abc123",
            "changed-snapshot",
            ["FoodDiary.Development.Mcp/Wiki/WikiTools.cs"],
            DateTimeOffset.UtcNow));
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
            service.GetDevelopmentContextAsync(
                "Change backend flow",
                "SomeCommand",
                "FoodDiary.Modules.Users.Application",
                CancellationToken.None));

        Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, exception.ErrorCode);
        await _executor.Received(1).ExecuteAsync(
            "brief",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_UsesPlannedPathForCleanWorktreeTestPlan() {
        ChangeSetSnapshot snapshot = new(
            "abc123",
            "clean-snapshot",
            [],
            DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetDevelopmentContextAsync(
            "Change frontend measurements",
            "MeasurementSystem",
            "FoodDiary.Web.Client/src/app",
            CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.Contains(
                "FoodDiary.Web.Client/src/app",
                StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ReportsExplicitRecoveryWhenSqlReaderIsNotConfigured() {
        ChangeSetSnapshot snapshot = new(
            "abc123",
            "clean-snapshot",
            [],
            DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Add cycle prediction",
            "cycle prediction",
            plannedPath: null,
            CancellationToken.None);

        Assert.True(result.PartialSuccess);
        Assert.Empty(result.ExpandedScopePaths);
        Assert.Equal("unavailable", result.ContextRetrievalSource);
        Assert.Contains(result.ComponentErrors, error =>
            string.Equals(error.ErrorCode, DevelopmentMcpErrorCodes.ContextSearchUnavailable, StringComparison.Ordinal) &&
            error.Message.Contains("graph-build", StringComparison.Ordinal));
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ReturnsPartialResultWhenTestPlanFails() {
        _executor.ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns<Task<WikiCommandResult>>(_ => throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.WikiCommandFailed,
                "test plan failed"));
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change backend flow",
            "SomeCommand",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.True(result.PartialSuccess);
        Assert.Null(result.TestPlan);
        Assert.Contains(result.ComponentErrors, error => string.Equals(
            error.Component,
            "test-plan",
            StringComparison.Ordinal));
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_KeepsCrossLayerCandidatesOutOfAnExplicitDirectoryPlan() {
        const string directory = "FoodDiary.Web.Client/src/app/features/cycle-tracking";
        const string candidate = "FoodDiary.Application.WeeklyCheckIn/CyclePredictionService.cs";
        ChangeSetSnapshot snapshot = new(
            "abc123",
            "clean-snapshot",
            [],
            DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult sqlContext = CreateSqlContext(ready: true, fresh: true) with {
            Candidates = [new WikiContextSearchCandidate(
                1,
                candidate,
                "code",
                "csharp",
                100,
                -1,
                ["SQLite FTS5 lexical match"])],
        };
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(sqlContext);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Add cycle prediction across frontend and backend",
            "cycle prediction",
            directory,
            CancellationToken.None);

        Assert.False(result.ScopeMismatch);
        Assert.False(result.CrossLayerScope);
        Assert.Equal(["Frontend"], result.EffectiveLayers);
        Assert.Contains(candidate, result.ExpandedScopePaths, StringComparer.Ordinal);
        Assert.Equal([directory], result.PlanningScopePaths);
        await _executor.Received(1).ExecuteAsync(
            "brief",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.Contains(directory, StringComparer.Ordinal) &&
                !arguments.Contains(candidate, StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetTestPlanAsync_PrefersExplicitChangesAndKeepsPlannedScope() {
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            "Change frontend measurements",
            ["planned/path"],
            ["explicit/changed.cs"],
            executedChecks: null,
            cancellationToken: CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments =>
                arguments.Contains("explicit/changed.cs", StringComparer.Ordinal) &&
                arguments.Contains("planned/path", StringComparer.Ordinal) &&
                !arguments.Contains("FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs", StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetTestPlanAsync_RequiresScopeForCleanWorktree() {
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(new ChangeSetSnapshot(
            "abc123",
            "clean-snapshot",
            [],
            DateTimeOffset.UtcNow));
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
            service.GetTestPlanAsync(
                intent: null,
                plannedPaths: null,
                changedPaths: null,
                executedChecks: null,
                cancellationToken: CancellationToken.None));

        Assert.Equal(DevelopmentMcpErrorCodes.TestPlanScopeRequired, exception.ErrorCode);
    }

    [Fact]
    public async Task GetTestPlanAsync_ReportsUnavailableBaselineForCleanPlannedScope() {
        ChangeSetSnapshot snapshot = new("abc123", "clean-snapshot", [], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            intent: "Inspect MCP",
            plannedPaths: ["FoodDiary.Development.Mcp"],
            changedPaths: null,
            executedChecks: null,
            cancellationToken: CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments =>
                arguments.Contains("-NoBaseline", StringComparer.Ordinal) &&
                !arguments.Contains("-BaseRef", StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_KeepsPlannedScopeWhenSqlIsUnavailable() {
        ChangeSetSnapshot snapshot = new("abc123", "clean-snapshot", [], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Update user",
            "UpdateUser",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.False(result.ScopeMismatch);
        Assert.Equal(["FoodDiary.Modules.Users.Application"], result.ExpandedScopePaths);
        Assert.True(result.PartialSuccess);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
        Assert.False(result.BaselineAvailable);
    }

    [Fact]
    public async Task GetChangeContextAsync_InvalidatesScopedCacheWhenPolicyOrGraphChanges() {
        DirectoryInfo root = Directory.CreateTempSubdirectory();
        try {
            string policy = Path.Combine(root.FullName, ".llm-wiki", "policies", "change-policies.json");
            string graph = Path.Combine(root.FullName, ".artifacts", "llm-wiki", "code-graph", "code-graph.fingerprint");
            Directory.CreateDirectory(Path.GetDirectoryName(policy)!);
            Directory.CreateDirectory(Path.GetDirectoryName(graph)!);
            await File.WriteAllTextAsync(policy, "one");
            DateTime stamp = File.GetLastWriteTimeUtc(policy);
            WikiQueryService service = new(_executor, _snapshots, repositoryRoot: root.FullName);
            _executor.ExecuteAsync("brief", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
                .Returns(_ => CreateResult("brief", []));
            Task<WikiCommandResult> BriefAsync() =>
                service.GetChangeContextAsync("adjust totals", "Modules/Meals", compact: true, CancellationToken.None);
            WikiCommandResult first = await BriefAsync();
            Assert.Same(first, await BriefAsync());
            await File.WriteAllTextAsync(policy, "two");
            File.SetLastWriteTimeUtc(policy, stamp);
            WikiCommandResult second = await BriefAsync();
            Assert.NotSame(first, second);
            await File.WriteAllTextAsync(graph, "rebuilt");
            Assert.NotSame(second, await BriefAsync());
        } finally {
            root.Delete(recursive: true);
        }
    }

    [Fact]
    public async Task GetTestPlanAsync_InvalidatesScopedCacheWhenDiscoveryChanges() {
        DirectoryInfo root = Directory.CreateTempSubdirectory();
        try {
            string tools = root.CreateSubdirectory(Path.Combine(".llm-wiki", "tools")).FullName;
            var service = new WikiQueryService(_executor, _snapshots, repositoryRoot: root.FullName);
            _executor.ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
                .Returns(_ => CreateResult("test-plan", []));
            Task<WikiCommandResult> PlanAsync() =>
                service.GetTestPlanAsync("meal", ["Modules/Meals"], changedPaths: null, executedChecks: null, CancellationToken.None);
            WikiCommandResult plan = await PlanAsync();
            foreach (string file in new[] { "Get-LlmWikiGraphTestPlan.ps1", "Get-LlmWikiTestPlan.ps1", "LlmWikiTestSourceScanner.cs" }) {
                Assert.Same(plan, await PlanAsync());
                await File.WriteAllTextAsync(Path.Combine(tools, file), "updated");
                WikiCommandResult updated = await PlanAsync();
                Assert.NotSame(plan, updated);
                plan = updated;
            }
        } finally {
            root.Delete(recursive: true);
        }
    }

    [Fact]
    public async Task GetTestPlanAsync_DoesNotReplaySatisfiedChecksWithoutTheirEvidence() {
        WikiQueryService service = new(_executor, _snapshots);
        WikiCommandResult satisfied = CreateResult("test-plan", []) with {
            StructuredOutput = JsonSerializer.SerializeToElement(new { commands = new[] { new { status = "satisfied" } } }),
        };
        WikiCommandResult pending = CreateResult("test-plan", []);
        _executor.ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(satisfied, pending);
        Task<WikiCommandResult> PlanAsync() =>
            service.GetTestPlanAsync("adjust totals", ["Modules/Meals"], changedPaths: null, executedChecks: null, CancellationToken.None);
        Assert.Same(satisfied, await PlanAsync());
        Assert.Same(pending, await PlanAsync());
    }

    [Fact]
    public async Task GetChangeContextAsync_ReusesSuccessfulResultForUnchangedSnapshot() {
        WikiRuntimeTelemetry telemetry = new();
        WikiQueryCache cache = new(TimeProvider.System, telemetry);
        WikiQueryService service = new(_executor, _snapshots, cache);
        _executor.ExecuteAsync("brief", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(CreateResult("brief", []));

        WikiCommandResult first = await service.GetChangeContextAsync(
            "Improve MCP cache",
            "FoodDiary.Development.Mcp",
            compact: true,
            CancellationToken.None);
        WikiCommandResult second = await service.GetChangeContextAsync(
            "Improve MCP cache",
            "FoodDiary.Development.Mcp",
            compact: true,
            CancellationToken.None);

        Assert.Same(first, second);
        await _executor.Received(1).ExecuteAsync(
            "brief",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
        WikiRuntimeMetrics metrics = cache.CaptureMetrics();
        Assert.Equal(1, metrics.QueryCache.Hits);
        Assert.Equal(1, metrics.QueryCache.Misses);
        Assert.Equal(0.5, metrics.QueryCache.HitRate);
    }

    [Fact]
    public async Task GetChangeContextAsync_RequestsOnlyThePlannedSnapshotScope() {
        ChangeSetSnapshot snapshot = new(
            "abc123",
            "scoped-snapshot",
            ["FoodDiary.Web.Client/src/app/unrelated.ts"],
            DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>())
            .Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetChangeContextAsync(
            "Inspect mediator behavior",
            "Shared/FoodDiary.Mediator",
            compact: true,
            CancellationToken.None);

        await _snapshots.Received(1).GetAsync(
            Arg.Is<IReadOnlyList<string>>(paths => paths.SequenceEqual(
                new[] { "Shared/FoodDiary.Mediator" },
                StringComparer.OrdinalIgnoreCase)),
            CancellationToken.None);
        await _executor.Received(1).ExecuteAsync(
            "brief",
            Arg.Is<IReadOnlyList<string>>(arguments =>
                !arguments.Contains("-ChangedPath", StringComparer.Ordinal) &&
                arguments.Contains("Shared/FoodDiary.Mediator", StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetChangeContextAsync_InvalidatesCacheWhenSnapshotFingerprintChanges() {
        ChangeSetSnapshot initial = new("abc123", "first", ["one.cs"], DateTimeOffset.UtcNow);
        ChangeSetSnapshot changed = new("abc123", "second", ["one.cs"], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(initial, changed);
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetChangeContextAsync("Improve MCP", plannedPath: null, compact: true, CancellationToken.None);
        await service.GetChangeContextAsync("Improve MCP", plannedPath: null, compact: true, CancellationToken.None);

        await _executor.Received(2).ExecuteAsync(
            "brief",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task TraceBackendFlowAsync_ReturnsExecutorResultForValidQuery() {
        ChangeSetSnapshot snapshot = new("abc123", "trace-snapshot", [], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiCommandResult expected = CreateResult("trace", ["FoodDiary.Application.Users/Handler.cs"]);
        _executor.ExecuteAsync("trace", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(expected);
        WikiQueryService service = new(_executor, _snapshots);

        WikiCommandResult result = await service.TraceBackendFlowAsync("SomeQuery", CancellationToken.None);

        Assert.Same(expected, result);
        await _executor.Received(1).ExecuteAsync(
            "trace",
            Arg.Is<IReadOnlyList<string>>(arguments => arguments.SequenceEqual(new[] {
                "-Format",
                "Json",
                "-Fast",
                "-TraceView",
                "Backend",
                "-Query",
                "SomeQuery",
            })),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetTestPlanAsync_RejectsIdenticalBaseAndHeadRevisions() {
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentMcpException exception = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
            service.GetTestPlanAsync(
                intent: null,
                plannedPaths: ["FoodDiary.Development.Mcp"],
                changedPaths: null,
                executedChecks: null,
                baseRevision: "REV123",
                headRevision: "rev123",
                cancellationToken: CancellationToken.None));

        Assert.Equal(DevelopmentMcpErrorCodes.InvalidRevisionRange, exception.ErrorCode);
    }

    [Theory]
    [InlineData(false, "explicit-head", "explicit-head")]
    [InlineData(true, "explicit-head", "explicit-head")]
    [InlineData(true, "HEAD", "abc123")]
    public async Task GetTestPlanAsync_UsesExplicitRevisionRangeWithoutOverlayingWorkspaceChanges(
        bool hasWorkspaceChanges,
        string headRevision,
        string expectedHeadRef) {
        ChangeSetSnapshot snapshot = new(
            "abc123",
            "revision-range-snapshot",
            hasWorkspaceChanges ? ["unrelated/changed.cs"] : [],
            DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            intent: null,
            plannedPaths: null,
            changedPaths: null,
            executedChecks: null,
            baseRevision: "explicit-base",
            headRevision: headRevision,
            cancellationToken: CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments =>
                arguments.Contains("-BaseRef", StringComparer.Ordinal) &&
                arguments.Contains("explicit-base", StringComparer.Ordinal) &&
                arguments.Contains("-HeadRef", StringComparer.Ordinal) &&
                arguments.Contains(expectedHeadRef, StringComparer.Ordinal) &&
                !arguments.Contains("-ChangedPath", StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetTestPlanAsync_AddsHeadRefEvenWithoutBaseline() {
        ChangeSetSnapshot cleanSnapshot = new("abc123", "clean-snapshot", [], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(cleanSnapshot);
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetTestPlanAsync(
            intent: null,
            plannedPaths: ["FoodDiary.Development.Mcp"],
            changedPaths: null,
            executedChecks: null,
            baseRevision: null,
            headRevision: "explicit-head-only",
            cancellationToken: CancellationToken.None);

        await _executor.Received(1).ExecuteAsync(
            "test-plan",
            Arg.Is<IReadOnlyList<string>>(arguments =>
                arguments.Contains("-NoBaseline", StringComparer.Ordinal) &&
                !arguments.Contains("-BaseRef", StringComparer.Ordinal) &&
                arguments.Contains("-HeadRef", StringComparer.Ordinal) &&
                arguments.Contains("explicit-head-only", StringComparer.Ordinal)),
            CancellationToken.None);
    }

    [Theory]
    [InlineData("Modules/Sample/Application/Handler.cs", "Application")]
    [InlineData("Modules/Sample/Application/Abstractions/Port.cs", "Application")]
    [InlineData("modules/Another/domain/Entity.cs", "Domain")]
    [InlineData("MODULES/Sample/INFRASTRUCTURE/Reader.cs", "Infrastructure")]
    [InlineData("Modules/Sample/Infrastructure/Model/Mapping.cs", "Infrastructure")]
    [InlineData("Modules\\Another\\Application\\Handler.cs", "Application")]
    [InlineData("Modules\\Another\\Infrastructure\\Model\\Mapping.cs", "Infrastructure")]
    [InlineData("Modules/Sample/Infrastructure", "Infrastructure")]
    [InlineData("Modules/Sample/tests/FoodDiary.Infrastructure.Tests/Test.cs", null)]
    [InlineData("Modules/Sample/Tests/Domain/Test.cs", null)]
    [InlineData("Modules/Sample/Unknown/Infrastructure/Reader.cs", null)]
    [InlineData("Modules/Sample/InfrastructureExtra/Reader.cs", null)]
    [InlineData("Modules/Sample/Contracts/Port.cs", null)]
    [InlineData("Modules//Infrastructure/Reader.cs", null)]
    [InlineData("ModulesExtra/Sample/Infrastructure/Reader.cs", null)]
    [InlineData("Other/Modules/Sample/Domain/Entity.cs", null)]
    [InlineData("FoodDiary.Infrastructure/Reader.cs", "Infrastructure")]
    [InlineData("FoodDiary.ReadModel.Composition/Dashboard/Reader.cs", "Infrastructure")]
    [InlineData("FoodDiary.ReadModel.Composition", "Infrastructure")]
    [InlineData("FoodDiary.ReadModel.CompositionExtra/Reader.cs", null)]
    [InlineData("fooddiary.domain\\Entity.cs", "Domain")]
    public async Task GetDevelopmentContextAsync_InfersExactModuleLayerSegments(string path, string? expectedLayer) {
        DevelopmentContext result = await GetDevelopmentContextForPathsAsync([path]);

        if (expectedLayer is null) {
            Assert.Empty(result.EffectiveLayers);
        } else {
            Assert.Equal([expectedLayer], result.EffectiveLayers);
        }
        Assert.False(result.CrossLayerScope);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_InfersInfrastructureDomainAndApiLayersAndIgnoresUnknownPaths() {
        string[] paths = [
            "FoodDiary.Infrastructure/Persistence/UserRepository.cs",
            "FoodDiary.Domain/Users/User.cs",
            "FoodDiary.Web.Api/Controllers/UsersController.cs",
            "Modules/Sample/Application/Abstractions/Port.cs",
            "Modules/Sample/Infrastructure/Model/Mapping.cs",
            "modules/Another/domain/Entity.cs",
            "Modules/Sample/tests/Infrastructure.Tests/Test.cs",
            "docs/unrelated-notes.md",
        ];
        DevelopmentContext result = await GetDevelopmentContextForPathsAsync(paths);

        Assert.Equal(["Api", "Application", "Domain", "Infrastructure"], result.EffectiveLayers);
        Assert.True(result.CrossLayerScope);
    }

    private async Task<DevelopmentContext> GetDevelopmentContextForPathsAsync(string[] paths) {
        ChangeSetSnapshot snapshot = new("abc123", "clean-snapshot", [], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult sqlContext = CreateSqlContext(ready: true, fresh: true) with {
            Candidates = [.. paths.Select((path, index) => new WikiContextSearchCandidate(
                index + 1,
                path,
                "code",
                "csharp",
                100 - index,
                -1,
                ["SQLite FTS5 lexical match"]))],
        };
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(sqlContext);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        return await service.GetDevelopmentContextAsync(
            "Change user persistence",
            "UpdateUser",
            plannedPath: null,
            CancellationToken.None);

    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ReportsMissingSqlReaderAsComponentError() {
        ChangeSetSnapshot snapshot = new("abc123", "clean-snapshot", [], DateTimeOffset.UtcNow);
        _snapshots.GetAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        _snapshots.RefreshAsync(Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>()).Returns(snapshot);
        WikiQueryService service = new(_executor, _snapshots);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Investigate flow",
            "SomeQuery",
            plannedPath: null,
            CancellationToken.None);

        Assert.True(result.PartialSuccess);
        Assert.Null(result.BackendTrace);
        Assert.Contains(
            result.ComponentErrors,
            error => string.Equals(error.Component, "context-search", StringComparison.Ordinal) &&
                string.Equals(
                    error.ErrorCode,
                    DevelopmentMcpErrorCodes.ContextSearchUnavailable,
                    StringComparison.Ordinal));
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_ReportsRecoveryWhenGraphRebuildThrows() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult stale = CreateSqlContext(
            ready: false,
            fresh: false,
            unavailableReason: "database-missing");
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(stale);
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns<Task<WikiCommandResult>>(_ => throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.WikiUnavailable,
                "graph rebuild failed"));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change user flow",
            "update user",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.Equal("unavailable", result.ContextRetrievalSource);
        Assert.Equal($"graph-refresh-{DevelopmentMcpErrorCodes.WikiUnavailable}", result.ContextFallbackReason);
        Assert.Contains(result.ComponentErrors, error =>
            string.Equals(error.ErrorCode, DevelopmentMcpErrorCodes.ContextSearchUnavailable, StringComparison.Ordinal) &&
            error.Message.Contains("graph-build", StringComparison.Ordinal));
        await _executor.Received(1).ExecuteAsync(
            "graph-build",
            Arg.Is<IReadOnlyList<string>>(args => args.SequenceEqual(new[] { "-Format", "Json", "-IfStale" })),
            CancellationToken.None);
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_PropagatesCancelledGraphRefreshWithoutAutomaticTrace() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(CreateSqlContext(
                ready: false,
                fresh: false,
                unavailableReason: "database-missing"));
        using CancellationTokenSource cancellation = new();
        await cancellation.CancelAsync();
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromCanceled<WikiCommandResult>(cancellation.Token));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.GetDevelopmentContextAsync(
            "Change user flow",
            "update user",
            "FoodDiary.Modules.Users.Application",
            cancellation.Token));

        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_TreatsFreshEmptyCandidatesAsNoSqlCandidates() {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult freshButEmpty = new(
            Authority: "sqlite-derived",
            Reader: "in-process-microsoft-data-sqlite",
            Ready: true,
            IndexedDocuments: 20_000,
            Fingerprint: "fts-fingerprint",
            UpdatedAtUtc: "2026-08-21T00:00:00Z",
            ChangeSetFingerprint: "snapshot-hash",
            GitHead: "abc123",
            Fresh: true,
            QueryTerms: ["user"],
            Candidates: [],
            QueryDurationMilliseconds: 1);
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(freshButEmpty);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Change user flow",
            "update user",
            "FoodDiary.Modules.Users.Application",
            CancellationToken.None);

        Assert.Equal("unavailable", result.ContextRetrievalSource);
        Assert.Equal("sqlite-no-candidates", result.ContextFallbackReason);
        Assert.Contains(result.ComponentErrors, error =>
            string.Equals(error.ErrorCode, DevelopmentMcpErrorCodes.ContextSearchUnavailable, StringComparison.Ordinal) &&
            error.Message.Contains("Refine the query", StringComparison.Ordinal));
        await _executor.DidNotReceive().ExecuteAsync(
            "graph-build",
            Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<CancellationToken>());
        await _executor.DidNotReceive().ExecuteAsync(
            "trace",
            Arg.Any<IReadOnlyList<string>>(),
            CancellationToken.None);
    }

    [Theory]
    [InlineData(null, "Any")]
    [InlineData("FoodDiary.Web.Client/src/app/feature.ts", "Frontend")]
    [InlineData("FoodDiary.Infrastructure/Migrations/2026_AddIndex.cs", "Database")]
    [InlineData("tests/FoodDiary.Application.Tests/SomeTest.cs", "Tests")]
    [InlineData("FoodDiary.Application.Users/Handler.cs", "Backend")]
    [InlineData("Modules/Meals/Presentation/Controllers/MealsController.cs", "Api")]
    [InlineData("Modules/Meals/PersistenceModel/Configurations/MealConfiguration.cs", "Database")]
    [InlineData("Modules/Meals/tests/Presentation/MealsControllerTests.cs", "Tests")]
    public async Task GetDevelopmentContextAsync_InfersSearchChangeTypeFromPlannedPath(
        string? plannedPath,
        string expectedChangeType) {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult fresh = CreateSqlContext(ready: true, fresh: true);
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(fresh);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        await service.GetDevelopmentContextAsync(
            "Intent text",
            "search query",
            plannedPath,
            CancellationToken.None);

        await contextSearch.Received(1).SearchAsync(
            query: Arg.Is<string>(value => string.Equals(value, "search query", StringComparison.Ordinal)),
            limit: Arg.Is(20),
            changeType: Arg.Is<string>(value => string.Equals(value, expectedChangeType, StringComparison.Ordinal)),
            module: Arg.Is<string?>(value => ReferenceEquals(value, null)),
            scopePaths: Arg.Is<IReadOnlyList<string>?>(paths => ReferenceEquals(plannedPath, null)
                ? !ReferenceEquals(paths, null) && paths.Count == 0
                : !ReferenceEquals(paths, null) && paths.Count == 1 && string.Equals(paths[0], plannedPath, StringComparison.Ordinal)),
            cancellationToken: Arg.Is(CancellationToken.None),
            expectedChangeSetFingerprint: Arg.Is<string?>(value => !string.IsNullOrWhiteSpace(value)));
    }

    [Theory]
    [InlineData("тест parser значений enum", "Tests")]
    [InlineData("валидатор тестовой отправки email template, не sender и не handler", "Any")]
    [InlineData("как сохранить тесто для блинов", "Any")]
    [InlineData("в каком тестовом файле проверены desktop mobile tablet", "Tests")]
    [InlineData("тестовый набор для проверки валидации", "Tests")]
    [InlineData("Покажи обработчик и тесты удаления записи о воде", "Any")]
    [InlineData("Покажи тесты обработчика удаления записи о воде", "Tests")]
    [InlineData("tests for the Web Push sender", "Tests")]
    [InlineData("component specs for auth dialog", "Tests")]
    [InlineData("update user handler", "Any")]
    [InlineData("Как вики выбирает тесты только по графу зависимостей?", "Any")]
    [InlineData("How does wiki select tests from the dependency graph?", "Any")]
    [InlineData("tests for wiki test plan selection", "Tests")]
    [InlineData("Как тестируется выбор тестов в вики?", "Tests")]
    [InlineData("Найди цепочку от формы до сохранения и пересчёта на сервере и тесты.", "Any")]
    [InlineData("Find the implementation and tests for updating a meal", "Any")]
    [InlineData("Trace the client and server flow, including tests", "Any")]
    [InlineData("Найди тесты и реализацию сохранения приёма пищи", "Any")]
    [InlineData("tests for the meal command handler", "Tests")]
    [InlineData("tests for code generation", "Tests")]
    [InlineData("tests for the backend flow", "Tests")]
    [InlineData("Find tests and the implementation of the backend flow", "Any")]
    public async Task GetDevelopmentContextAsync_InfersTestSearchTypeFromQueryWithoutPlannedPath(
        string query,
        string expectedChangeType) {
        IWikiContextSearch contextSearch = Substitute.For<IWikiContextSearch>();
        contextSearch.SearchAsync(
            Arg.Any<string>(),
            Arg.Any<int>(),
            Arg.Any<string>(),
            Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(),
            Arg.Any<CancellationToken>(),
            Arg.Any<string?>()).Returns(CreateSqlContext(ready: true, fresh: true));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: contextSearch);

        await service.GetDevelopmentContextAsync(
            "Intent text",
            query,
            plannedPath: null,
            CancellationToken.None);

        await contextSearch.Received(1).SearchAsync(
            query: Arg.Is<string>(value => string.Equals(value, query, StringComparison.Ordinal)),
            limit: Arg.Is(20),
            changeType: Arg.Is<string>(value => string.Equals(value, expectedChangeType, StringComparison.Ordinal)),
            module: Arg.Is<string?>(value => ReferenceEquals(value, null)),
            scopePaths: Arg.Is<IReadOnlyList<string>?>(paths =>
                !ReferenceEquals(paths, null) && paths.Count == 0),
            cancellationToken: Arg.Is(CancellationToken.None),
            expectedChangeSetFingerprint: Arg.Is<string?>(value => !string.IsNullOrWhiteSpace(value)));
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, false)]
    [InlineData(false, true)]
    public async Task GetDevelopmentContextAsync_SeparatesDiscoveryFromExactPlanning(bool navigationOnly, bool ambiguous) {
        const string handler = "Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs";
        const string other = "Modules/Users/Application/Commands/UpdateUser/UpdateUserCommandHandler.cs";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult ranked = CreateSqlContext(ready: true, fresh: true) with {
            Candidates = [
                new(1, handler, "code", "csharp", 200, -1, ["exact file identity"], Ambiguous: ambiguous),
                new(2, other, "code", "csharp", 100, -1, ["lexical match"]),
            ],
        };
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>()).Returns(ranked);
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Understand meal creation", "CreateMealCommandHandler", plannedPath: null, baseRevision: null,
            headRevision: null, navigationOnly, CancellationToken.None);

        Assert.Equal(navigationOnly, result.NavigationOnly);
        Assert.True(result.ExactFileNameMatch);
        Assert.Contains(other, result.ExpandedScopePaths, StringComparer.Ordinal);
        Assert.False(result.PartialSuccess);
        if (navigationOnly) {
            Assert.Empty(result.PlanningScopePaths!);
            Assert.Null(result.TestPlan);
            Assert.Null(result.ChangeContext);
            Assert.Empty(_executor.ReceivedCalls());
        } else {
            Assert.Contains(handler, result.PlanningScopePaths!, StringComparer.Ordinal);
            Assert.Equal(ambiguous, result.PlanningScopePaths!.Contains(other, StringComparer.OrdinalIgnoreCase));
            await _executor.Received(1).ExecuteAsync("test-plan",
                Arg.Is<IReadOnlyList<string>>(args => args.Contains(handler) && args.Contains(other) == ambiguous),
                Arg.Any<CancellationToken>());
        }
    }

    [Theory]
    [InlineData(true, 12)]
    [InlineData(false, 10)]
    public async Task GetDevelopmentContextAsync_KeepsListedSourcesInNavigationWithoutExpandingPlanning(
        bool navigationOnly, int expectedPaths) {
        WikiContextSearchCandidate[] matches = [.. Enumerable.Range(1, 13).Select(i =>
            new WikiContextSearchCandidate(i, FormattableString.Invariant($"Modules/Meals/Application/GetMeal{i}QueryHandler.cs"),
                "code", "csharp", 200 - i, -1, [i <= 12 ? SqliteContextSearchReader.ExplicitSourceReason : "lexical match"]))];
        string query = string.Join(' ', matches.Take(12).Select(c => Path.GetFileNameWithoutExtension(c.Path)));
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with { Candidates = matches });
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search);

        DevelopmentContext context = await service.GetDevelopmentContextAsync(
            "Review meal readers", query, plannedPath: null, baseRevision: null,
            headRevision: null, navigationOnly, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(matches.Take(expectedPaths).Select(c => c.Path), context.ToCompact().ExpandedScopePaths, StringComparer.Ordinal),
            () => Assert.Equal(navigationOnly ? 0 : 10, context.PlanningScopePaths!.Count));
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_UnmatchedIdentifierLabelsAlternativesWithoutInventingAnExactSource() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search);
        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Find by identifier", "ZXNoSuchDomainHandler970315", plannedPath: null, baseRevision: null,
            headRevision: null, navigationOnly: true, CancellationToken.None);

        Assert.False(result.ExactFileNameMatch);
        Assert.Contains(result.ToCompact().RetrievalWarnings, warning => warning.Contains("No exact file name", StringComparison.Ordinal));
        Assert.Empty(result.PlanningScopePaths!);
    }

    private static WikiCommandResult CreateResult(
        string command,
        IReadOnlyList<string> referencedPaths,
        IReadOnlyList<string>? scopePaths = null) => new(
        command,
        RawOutput: null,
        StructuredOutput: null,
        RepositoryRoot: "repository",
        GitHead: "abc123",
        OutputLines: [],
        ReferencedPaths: referencedPaths,
        RequiredChecks: [],
        Warnings: [],
        ScopePaths: scopePaths);

    private static WikiContextSearchResult CreateSqlContext(
        bool ready,
        bool fresh,
        string? unavailableReason = null) => new(
        Authority: "sqlite-derived",
        Reader: "in-process-microsoft-data-sqlite",
        Ready: ready,
        IndexedDocuments: 20_000,
        Fingerprint: "fts-fingerprint",
        UpdatedAtUtc: "2026-08-21T00:00:00Z",
        ChangeSetFingerprint: "snapshot-hash",
        GitHead: "abc123",
        Fresh: fresh,
        QueryTerms: ["user"],
        Candidates: ready
            ? [new WikiContextSearchCandidate(
                1,
                "FoodDiary.Application.Users/PrimaryHandler.cs",
                "code",
                "csharp",
                100,
                -1,
                ["SQLite FTS5 lexical match"])]
            : [],
        QueryDurationMilliseconds: 1,
        UnavailableReason: unavailableReason);
}
