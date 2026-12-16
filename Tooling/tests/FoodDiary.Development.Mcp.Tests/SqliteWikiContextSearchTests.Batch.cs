using System.Collections;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Fact]
    public async Task SearchAsync_ReusesOnlyRankingsForTheCurrentSnapshotPolicyAndProjection() {
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        Task<WikiContextSearchResult> SearchAsync(string fingerprint = "fixture-change-set", int limit = 10) =>
            reader.SearchAsync("LogsController", limit, "Any", module: null, scopePaths: null, CancellationToken.None, fingerprint);
        WikiContextSearchResult first = await SearchAsync();
        Assert.True(first.Fresh);
        Assert.NotEmpty(first.Candidates);
        WikiContextSearchResult hit = await SearchAsync();
        Assert.Multiple(
            () => Assert.Same(first.Candidates, hit.Candidates),
            () => Assert.Same(first.QueryTerms, hit.QueryTerms));
        Assert.NotSame(first.Candidates, (await SearchAsync(limit: 1)).Candidates);
        WikiContextSearchResult mismatch = await SearchAsync("different");
        Assert.Multiple(
            () => Assert.Equal("snapshot-mismatch", mismatch.UnavailableReason),
            () => Assert.Equal(first.QueryTerms, mismatch.QueryTerms),
            () => Assert.Empty(mismatch.Candidates));
        string path = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        await File.AppendAllTextAsync(path, " ");
        WikiContextSearchResult updated = await SearchAsync();
        Assert.NotSame(first.Candidates, updated.Candidates);
        ExecuteBatchFixtureSql("UPDATE metadata SET value='replacement' WHERE key='context_search_fingerprint';");
        WikiContextSearchResult rebuilt = await SearchAsync();
        Assert.NotSame(updated.Candidates, rebuilt.Candidates);
        Assert.Equal("replacement", rebuilt.Fingerprint);
        ExecuteBatchFixtureSql("DELETE FROM metadata WHERE key='typescript_projection_complete';");
        Assert.Equal("typescript-projection-incomplete", (await SearchAsync()).UnavailableReason);
    }

    [Fact]
    public async Task SearchBatchAsync_ReusesRankingAcrossTransactionsOnlyWhilePolicyAndProjectionMatch() {
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        async Task<WikiContextSearchResult> LookupAsync(string? fingerprint = "fixture-change-set") =>
            Assert.Single(await reader.SearchBatchAsync([("LogsController", 6, "Any")], CancellationToken.None, fingerprint));

        WikiContextSearchResult first = await LookupAsync();
        Assert.NotEmpty(first.Candidates);
        Assert.Same(first.Candidates, (await LookupAsync()).Candidates);
        Assert.Equal("snapshot-mismatch", (await LookupAsync("another-worktree")).UnavailableReason);
        Assert.False((await LookupAsync(fingerprint: null)).Fresh);

        ExecuteBatchFixtureSql("UPDATE metadata SET value='2026-08-22T00:00:00Z' WHERE key='context_search_updated_at_utc';");
        WikiContextSearchResult refreshed = await LookupAsync();
        Assert.NotSame(first.Candidates, refreshed.Candidates);
        Assert.Same(refreshed.Candidates, (await LookupAsync()).Candidates);
        await File.AppendAllTextAsync(Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json"), " ");
        Assert.NotSame(refreshed.Candidates, (await LookupAsync()).Candidates);
        ExecuteBatchFixtureSql("DELETE FROM metadata WHERE key='typescript_projection_complete';");
        Assert.Equal("typescript-projection-incomplete", (await LookupAsync()).UnavailableReason);
    }

    [Theory]
    [InlineData("UPDATE metadata SET value='false' WHERE key='typescript_projection_complete';")]
    [InlineData("DELETE FROM metadata WHERE key='typescript_projection_complete';")]
    public async Task SearchAsync_RefusesIncompleteFrontendEvenOnMatchingSnapshot(string sql) {
        ExecuteBatchFixtureSql(sql);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult single = await reader.SearchAsync("coveragebranch", 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        IReadOnlyList<WikiContextSearchResult> results = await reader.SearchBatchAsync(
            [("coveragebranch", 10, "Frontend"), ("coveragebranch", 10, "Any"), ("USDA foods search", 10, "Backend")],
            CancellationToken.None, "fixture-change-set");

        Assert.All(new[] { single, results[0], results[1] }, result => Assert.Multiple(
            () => Assert.Equal("typescript-projection-incomplete", result.UnavailableReason),
            () => Assert.False(result.Ready), () => Assert.False(result.Fresh), () => Assert.Empty(result.Candidates)));
        Assert.True(results[2].Ready);
        Assert.True(results[2].Fresh);
        Assert.NotEmpty(results[2].Candidates);

        WikiContextSearchResult isolated = await reader.SearchAsync("USDA foods search", 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set", allowBackendOnly: true);
        Assert.True(isolated.Ready);
        Assert.NotEmpty(isolated.Candidates);
        WikiContextSearchResult frontend = await reader.SearchAsync("coveragebranch", 10, "Frontend", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set", allowBackendOnly: true);
        Assert.Equal("typescript-projection-incomplete", frontend.UnavailableReason);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SearchBatchAsync_CorruptProjectionPreservesPerQueryFailuresAndReleasesTheFile(bool invalidFile) {
        SqliteConnection.ClearAllPools();
        if (invalidFile) {
            await File.WriteAllTextAsync(_databasePath, "not a SQLite database");
        } else {
            ExecuteBatchFixtureSql("DROP TABLE metadata;");
        }

        IReadOnlyList<WikiContextSearchResult> results = await new SqliteContextSearchReader(_fixtureRoot).SearchBatchAsync(
            [("telemetry logs", 10, "Any"), ("USDA foods", 10, "Backend")], CancellationToken.None, "fixture-change-set");

        Assert.Equal(2, results.Count);
        Assert.All(results, result => Assert.Multiple(
            () => Assert.False(result.Ready),
            () => Assert.StartsWith("sqlite-error-", result.UnavailableReason, StringComparison.Ordinal),
            () => Assert.Empty(result.Candidates)));
        SqliteConnection.ClearAllPools();
        string moved = _databasePath + ".released";
        File.Move(_databasePath, moved);
        File.Move(moved, _databasePath);
    }

    [Fact]
    public async Task SearchBatchAsync_RejectsInvalidRequestsBeforeOpeningTheDatabase() {
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        await Assert.ThrowsAsync<ArgumentNullException>(() => reader.SearchBatchAsync(requests: null!, CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => reader.SearchBatchAsync([(" ", 10, "Any")], CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => reader.SearchBatchAsync([("stock", 0, "Any")], CancellationToken.None));
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.SearchBatchAsync([], cancellation.Token));
    }

    [Fact]
    public async Task SearchBatchAsync_MatchesOrderedIndividualSearches() {
        (string Query, int Limit, string ChangeType)[] requests = [
            ("web API telemetry logs", 20, "Any"),
            ("USDA foods search", 10, "Backend"),
            ("!!!", 10, "Any"),
            ("web API telemetry logs", 20, "Any"),
        ];
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        List<WikiContextSearchResult> expected = [];
        foreach ((string query, int limit, string changeType) in requests) {
            expected.Add(await reader.SearchAsync(query, limit, changeType, module: null, scopePaths: null,
                CancellationToken.None, "fixture-change-set"));
        }
        IReadOnlyList<WikiContextSearchResult> actual = await reader.SearchBatchAsync(requests, CancellationToken.None, "fixture-change-set");
        Assert.Equal(JsonSerializer.Serialize(expected.Select(result => result with { QueryDurationMilliseconds = 0 })),
            JsonSerializer.Serialize(actual.Select(result => result with { QueryDurationMilliseconds = 0 })));
    }

    [Fact]
    public async Task SearchBatchAsync_ReusesOnlyIdenticalSuccessfulRequestsWithinOneSnapshot() {
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        IReadOnlyList<WikiContextSearchResult> results = await reader.SearchBatchAsync(
            [("USDA foods search", 10, "Backend"), ("USDA foods search", 1, "Backend"),
             ("USDA foods search", 10, "Any"), ("USDA foods search", 10, "Backend"),
             ("!!!", 10, "Any"), ("!!!", 10, "Any")], CancellationToken.None, "fixture-change-set");

        Assert.NotEmpty(results[0].Candidates);
        Assert.Multiple(
            () => Assert.Single(results[1].Candidates),
            () => Assert.NotSame(results[0].Candidates, results[1].Candidates),
            () => Assert.NotSame(results[0].Candidates, results[2].Candidates),
            () => Assert.Same(results[0].Candidates, results[3].Candidates),
            () => Assert.Equal(0d, results[3].QueryDurationMilliseconds),
            () => Assert.False(results[4].Ready),
            () => Assert.NotSame(results[4], results[5]));

        ExecuteBatchFixtureSql("UPDATE metadata SET value='changed' WHERE key='change_set_fingerprint';");
        WikiContextSearchResult changed = Assert.Single(await reader.SearchBatchAsync(
            [("USDA foods search", 10, "Backend")], CancellationToken.None, "fixture-change-set"));
        Assert.Equal("snapshot-mismatch", changed.UnavailableReason);
    }

    [Theory]
    [InlineData("stale", "snapshot-mismatch")]
    [InlineData("missing", "database-missing")]
    [InlineData("empty", "fts-projection-not-ready")]
    public async Task SearchBatchAsync_PreservesUnavailableStates(string mode, string reason) {
        if (string.Equals(mode, "missing", StringComparison.Ordinal)) {
            SqliteConnection.ClearAllPools();
            File.Delete(_databasePath);
        }
        if (string.Equals(mode, "empty", StringComparison.Ordinal)) { ExecuteBatchFixtureSql("DELETE FROM context_search;"); }
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        IReadOnlyList<WikiContextSearchResult> results = await reader.SearchBatchAsync(
            [("USDA foods search", 10, "Any"), ("telemetry logs", 10, "Any")], CancellationToken.None,
            string.Equals(mode, "stale", StringComparison.Ordinal) ? "different-snapshot" : "fixture-change-set");
        Assert.Equal(2, results.Count);
        Assert.All(results, result => Assert.Multiple(() => Assert.False(result.Ready),
            () => Assert.Equal(reason, result.UnavailableReason), () => Assert.Empty(result.Candidates)));
    }

    [Fact]
    public async Task SearchBatchAsync_KeepsOneSnapshotAndRevalidatesTheNextBatch() {
        ExecuteBatchFixtureSql("PRAGMA journal_mode=WAL;");
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        var requests = new PreparedBatchRequests([("USDA foods search", 10, "Any"), ("telemetry logs", 10, "Any")],
            () => ExecuteBatchFixtureSql("UPDATE metadata SET value='new-snapshot' WHERE key='change_set_fingerprint'; DELETE FROM context_search;"));
        IReadOnlyList<WikiContextSearchResult> pinned = await reader.SearchBatchAsync(requests, CancellationToken.None, "fixture-change-set");
        Assert.All(pinned, result => Assert.Multiple(() => Assert.True(result.Ready),
            () => Assert.Equal("fixture-change-set", result.ChangeSetFingerprint), () => Assert.NotEmpty(result.Candidates)));
        IReadOnlyList<WikiContextSearchResult> refreshed = await reader.SearchBatchAsync([("USDA foods search", 10, "Any")],
            CancellationToken.None, "fixture-change-set");
        WikiContextSearchResult unavailable = Assert.Single(refreshed);
        Assert.False(unavailable.Ready);
        Assert.Equal("new-snapshot", unavailable.ChangeSetFingerprint);
        Assert.Empty(unavailable.Candidates);
    }

    [Fact]
    public async Task SearchBatchAsync_CancellationReleasesTheOwnedConnection() {
        // Release the fixture constructor's pooled writer before testing the
        // batch's own non-pooled connection lifetime.
        SqliteConnection.ClearAllPools();
        using var cancellation = new CancellationTokenSource();
        var requests = new PreparedBatchRequests([("telemetry logs", 10, "Any")], cancellation.Cancel);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.SearchBatchAsync(requests, cancellation.Token, "fixture-change-set"));
        string renamed = _databasePath + ".closed";
        File.Move(_databasePath, renamed);
        File.Move(renamed, _databasePath);
        Assert.Empty(await reader.SearchBatchAsync([], CancellationToken.None));
    }

    private void ExecuteBatchFixtureSql(string sql) {
        using SqliteConnection connection = new(new SqliteConnectionStringBuilder { DataSource = _databasePath, Pooling = false }.ToString());
        connection.Open();
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    [ExcludeFromCodeCoverage]
    private sealed class PreparedBatchRequests((string Query, int Limit, string ChangeType)[] requests, Action afterPreparation)
        : IReadOnlyList<(string Query, int Limit, string ChangeType)> {
        private int _enumerations;
        public int Count => requests.Length;
        public (string Query, int Limit, string ChangeType) this[int index] => requests[index];
        public IEnumerator<(string Query, int Limit, string ChangeType)> GetEnumerator() {
            if (++_enumerations == 2) { afterPreparation(); }
            return ((IEnumerable<(string Query, int Limit, string ChangeType)>)requests).GetEnumerator();
        }
        IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
    }
}
