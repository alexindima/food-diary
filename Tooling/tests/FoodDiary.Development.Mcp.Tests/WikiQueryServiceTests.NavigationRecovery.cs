using FoodDiary.Development.Mcp.Tools;
using ModelContextProtocol.Protocol;
using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class WikiQueryServiceTests {
    [Theory]
    [InlineData("Найти порции рецепта", null, "Найти порции рецепта")]
    [InlineData(null, "RecipeServingSearch", "RecipeServingSearch")]
    [InlineData("Найти порции рецепта", "RecipeServingSearch", "RecipeServingSearch")]
    public async Task ContextTool_UsesTheProvidedSearchTextForNavigation(string? intent, string? query, string expected) {
        IWikiContextSearch search = CreateNavigationReader();
        var tools = new WikiTools(new WikiQueryService(_executor, _snapshots, contextSearch: search),
            Substitute.For<IServerStatusService>());

        CallToolResult result = await tools.GetDevelopmentContextAsync(intent, query, navigationOnly: true);

        Assert.False(result.IsError);
        await search.Received(1).SearchAsync(expected, Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), "snapshot-hash");
        Assert.Empty(_executor.ReceivedCalls());
    }

    [Theory]
    [InlineData("DayNutritionSummaryComponent styles", "named component styles", true)]
    [InlineData("day nutrition summary styles", "named component styles", true)]
    [InlineData("HydrationHistoryComponent consumers", "indexed component consumer", true)]
    [InlineData("где используется fd-ai-photo-result?", "indexed component consumer", true)]
    [InlineData("HydrationHistoryComponent consumers ReadHydrationQuery", "indexed component consumer", false)]
    [InlineData("DayNutritionSummaryComponent styles backend", "named component styles", false)]
    [InlineData("DayNutritionSummaryComponent styles", "SQLite FTS5 lexical match", false)]
    public void ComponentLookup_SuppressesIncidentalServerLinksOnlyForFocusedViews(string query, string reason, bool focused) {
        WikiContextSearchCandidate top = reason.Equals("indexed component consumer", StringComparison.Ordinal)
            ? new(1, "FoodDiary.Web.Client/card.html", "query-document", "frontend-contracts", 1, 0, [reason])
            : new(1, "FoodDiary.Web.Client/day-nutrition-summary.scss", "code", "scss", 1, 0, [reason]);
        Assert.Equal(focused, WikiQueryService.IsFocusedComponentLookup(query, top));
        Assert.False(WikiQueryService.IsFocusedComponentLookup(query, top with { Ambiguous = true }));
        Assert.False(WikiQueryService.IsFocusedComponentLookup(query, top with { Path = "Modules/Meals/Summary.cs" }));
    }

    [Theory]
    [InlineData("", "private query", true)]
    [InlineData("private intent", "  ", false)]
    public async Task GetDevelopmentContextAsync_BlankInputsHaveAnExplicitCodeBeforeReadingGit(
        string intent, string query, bool navigationOnly) {
        var service = new WikiQueryService(_executor, _snapshots);
        DevelopmentMcpResult<DevelopmentContext> result = await ToolExecution.RunAsync(() =>
            service.GetDevelopmentContextAsync(intent, query, "private/path", baseRevision: null, headRevision: null, navigationOnly, CancellationToken.None),
            CancellationToken.None);

        Assert.False(result.Success);
        Assert.Equal(DevelopmentMcpErrorCodes.InvalidContextInput, result.ErrorCode);
        Assert.NotNull(result.ErrorMessage);
        Assert.DoesNotContain("private", result.ErrorMessage, StringComparison.Ordinal);
        Assert.Empty(_snapshots.ReceivedCalls());
        Assert.Empty(_executor.ReceivedCalls());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GetDevelopmentContextAsync_NavigationRetriesChangedSnapshotWithFreshGitAndNewResults(bool interruptedWriter) {
        ChangeSetSnapshot settled = new("other-head", "settled", ["New.cs"], DateTimeOffset.UtcNow);
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>()).Returns(settled);
        var telemetry = new WikiRuntimeTelemetry();
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult first = interruptedWriter
            ? CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch")
            : CreateSqlContext(ready: true, fresh: true);
        WikiContextSearchResult current = CreateSqlContext(ready: true, fresh: true) with {
            ChangeSetFingerprint = settled.Fingerprint,
            GitHead = settled.GitHead,
            Candidates = [new WikiContextSearchCandidate(1, "New.cs", "code", "symbol", 80, 1, [])],
        };
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(call => string.Equals(call.ArgAt<string>(6), settled.Fingerprint, StringComparison.Ordinal) ? current : first);
        if (interruptedWriter) {
            _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
                .Returns(Task.FromException<WikiCommandResult>(
                    new DevelopmentMcpException(DevelopmentMcpErrorCodes.SnapshotChanged, "Changed during publication.")));
        }
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search, telemetry: telemetry);

        DevelopmentContext result = await service.GetDevelopmentContextAsync(
            "Inspect", "Candidate", plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None);

        Assert.Equal(settled.GitHead, result.GitHead);
        Assert.Equal(settled.Fingerprint, result.SnapshotFingerprint);
        Assert.Equal(["New.cs"], result.ExpandedScopePaths);
        Assert.Empty(result.ComponentErrors);
        Assert.Equal(1, Assert.Single(telemetry.Capture(0).CommandStageTimings, t => t.Stage is "snapshot-retry").Samples);
        await _snapshots.Received(3).RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>());
        await _executor.Received(interruptedWriter ? 1 : 0).ExecuteAsync(
            Arg.Any<string>(), Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("published", "published", true)]
    [InlineData("stale", "published", false)]
    [InlineData("published", "another-edit", false)]
    public async Task NavigationAfterFailedBuild_OnlyReusesAnIndependentlyPublishedStableSnapshot(
        string indexed, string final, bool succeeds) {
        ChangeSetSnapshot published = new("head", "published", ["New.cs"], DateTimeOffset.UtcNow);
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>())
            .Returns(published, published with { Fingerprint = final });
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult stale = CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch");
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(stale, string.Equals(indexed, published.Fingerprint, StringComparison.Ordinal)
                ? CreateSqlContext(ready: true, fresh: true) with { ChangeSetFingerprint = indexed }
                : stale);
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException<WikiCommandResult>(
                new DevelopmentMcpException(DevelopmentMcpErrorCodes.WikiCommandFailed, "Graph publication failed.")));
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search);

        Task<DevelopmentContext> request = service.GetDevelopmentContextAsync("Inspect", "Candidate",
            plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None);
        if (succeeds) {
            DevelopmentContext result = await request;
            Assert.Equal(published.Fingerprint, result.SnapshotFingerprint);
            Assert.Equal("sqlite", result.ContextRetrievalSource);
            Assert.Empty(result.ComponentErrors);
        } else {
            DevelopmentMcpException error = await Assert.ThrowsAsync<DevelopmentMcpException>(() => request);
            Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, error.ErrorCode);
        }
        await search.Received(1).SearchAsync("Candidate", Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), published.Fingerprint);
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true, 2)]
    [InlineData(false, 3)]
    public async Task GetDevelopmentContextAsync_NavigationRejectsASecondChangeWithoutAnotherRetry(
        bool duringSettling, int expectedRefreshes) {
        ChangeSetSnapshot changed = new("head", "changed", [], DateTimeOffset.UtcNow);
        ChangeSetSnapshot again = changed with { Fingerprint = "changed-again" };
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>())
            .Returns(changed, duringSettling ? again : changed, again);
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: CreateNavigationReader());

        DevelopmentMcpException error = await Assert.ThrowsAsync<DevelopmentMcpException>(() =>
            service.GetDevelopmentContextAsync("Inspect", "Candidate", plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None));

        Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, error.ErrorCode);
        await _snapshots.Received(expectedRefreshes).RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>());
        Assert.Empty(_executor.ReceivedCalls());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_CallerCanCancelNavigationRecovery() {
        using var cancellation = new CancellationTokenSource();
        ChangeSetSnapshot changed = new("head", "changed", [], DateTimeOffset.UtcNow);
        var retrying = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var pending = new TaskCompletionSource<ChangeSetSnapshot>(TaskCreationOptions.RunContinuationsAsynchronously);
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>()).Returns(
            _ => Task.FromResult(changed),
            call => {
                retrying.TrySetResult();
                return pending.Task.WaitAsync(call.ArgAt<CancellationToken>(1));
            });
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: CreateNavigationReader());

        Task<DevelopmentContext> request = service.GetDevelopmentContextAsync(
            "Inspect", "Candidate", plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, cancellation.Token);
        await retrying.Task.WaitAsync(TimeSpan.FromSeconds(10), cancellation.Token);
        await cancellation.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => request);
        await _snapshots.Received(2).RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task NavigationAfterPublicationOvertake_ReusesTheMatchingGraphWithoutASecondBuild() {
        var current = new ChangeSetSnapshot("new", "winner", [], DateTimeOffset.UtcNow);
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>())
            .Returns(current with { Fingerprint = "previous" }, current);
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        WikiContextSearchResult stale = CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch");
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(stale, stale with { ChangeSetFingerprint = "winner" },
                CreateSqlContext(ready: true, fresh: true) with { ChangeSetFingerprint = "winner", GitHead = "new" });
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(CreateResult("graph-build", []));
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search);

        DevelopmentContext result = await service.GetDevelopmentContextAsync("Inspect", "Candidate",
            plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None);

        Assert.Equal("winner", result.SnapshotFingerprint);
        Assert.Equal("winner", result.SqlContextSearch!.ChangeSetFingerprint);
        Assert.Empty(result.ComponentErrors);
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("latest", "latest", true)]
    [InlineData("latest", "more-edits", false)]
    [InlineData("stale", "latest", false)]
    public async Task NavigationRetryUsesTheWritersNewSnapshotOnlyWhenTheFinalReadMatches(
        string indexed, string final, bool expectedSuccess) {
        var settled = new ChangeSetSnapshot("head", "settled", [], DateTimeOffset.UtcNow);
        _snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>())
            .Returns(settled, settled, settled with { Fingerprint = "latest" }, settled with { Fingerprint = final });
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true),
                CreateSqlContext(ready: false, fresh: false, unavailableReason: "snapshot-mismatch"),
                CreateSqlContext(ready: true, fresh: true) with {
                    ChangeSetFingerprint = indexed,
                    GitHead = "head",
                    Candidates = [new WikiContextSearchCandidate(1, "Latest.cs", "code", "symbol", 80, 1, [])],
                });
        _executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(CreateResult("graph-build", []));
        var service = new WikiQueryService(_executor, _snapshots, contextSearch: search);
        Task<DevelopmentContext> request = service.GetDevelopmentContextAsync("Inspect", "Candidate",
            plannedPath: null, baseRevision: null, headRevision: null, navigationOnly: true, CancellationToken.None);
        if (expectedSuccess) {
            DevelopmentContext result = await request;
            Assert.Equal("latest", result.SnapshotFingerprint);
            Assert.Equal(["Latest.cs"], result.ExpandedScopePaths);
        } else {
            DevelopmentMcpException error = await Assert.ThrowsAsync<DevelopmentMcpException>(() => request);
            Assert.Equal(DevelopmentMcpErrorCodes.SnapshotChanged, error.ErrorCode);
        }
        await _executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    private static IWikiContextSearch CreateNavigationReader() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(call => CreateSqlContext(ready: true, fresh: true) with { ChangeSetFingerprint = call.ArgAt<string>(6) });
        return search;
    }
}
