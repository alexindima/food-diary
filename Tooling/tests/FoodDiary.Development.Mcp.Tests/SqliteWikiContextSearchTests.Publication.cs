using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Theory]
    [InlineData("requested")]
    [InlineData("after-save")]
    public async Task NavigationWaiterReadsAnExactPublicationBeforeTheWriterCommandReturns(string published) {
        IChangeSetSnapshotService snapshots = Substitute.For<IChangeSetSnapshotService>();
        IWikiCommandExecutor executor = Substitute.For<IWikiCommandExecutor>();
        var snapshot = new ChangeSetSnapshot("fixture-head", "requested", [], DateTimeOffset.UtcNow);
        snapshots.GetAsync(relevantPaths: null, Arg.Any<CancellationToken>()).Returns(snapshot);
        snapshots.RefreshAsync(relevantPaths: null, Arg.Any<CancellationToken>())
            .Returns(snapshot with { Fingerprint = published });
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource<WikiCommandResult>(TaskCreationOptions.RunContinuationsAsynchronously);
        executor.ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                started.TrySetResult();
                return release.Task;
            });
        var search = new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry());
        var service = new WikiQueryService(executor, snapshots, contextSearch: search);
        Task<DevelopmentContext> NavigateAsync(string query) => service.GetDevelopmentContextAsync(
            "Inspect", query, plannedPath: null, baseRevision: null, headRevision: null,
            navigationOnly: true, CancellationToken.None);
        Task<DevelopmentContext> writer = NavigateAsync("LogsController");
        await started.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Task<DevelopmentContext> waiter = NavigateAsync("TelemetryPrivacyProcessor");
        try {
            Assert.False(waiter.IsCompleted);
            ExecuteBatchFixtureSql($"UPDATE metadata SET value = '{published}' WHERE key = 'change_set_fingerprint';");
            try {
                await waiter.WaitAsync(TimeSpan.FromSeconds(5));
            } catch (TimeoutException) {
                Assert.Fail("Reader still blocked after the exact SQLite publication became visible.");
            }
            DevelopmentContext result = await waiter;
            Assert.False(writer.IsCompleted);
            Assert.Equal(published, result.SnapshotFingerprint);
            Assert.Equal(published, result.SqlContextSearch!.ChangeSetFingerprint);
            Assert.EndsWith("/TelemetryPrivacyProcessor.cs", result.ExpandedScopePaths![0], StringComparison.Ordinal);
        } finally {
            release.TrySetResult(new WikiCommandResult("graph-build", RawOutput: null, StructuredOutput: null,
                _fixtureRoot, "fixture-head", [], [], [], []));
            await Task.WhenAll(writer, waiter).WaitAsync(TimeSpan.FromSeconds(10));
        }
        await executor.Received(1).ExecuteAsync("graph-build", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }
}
