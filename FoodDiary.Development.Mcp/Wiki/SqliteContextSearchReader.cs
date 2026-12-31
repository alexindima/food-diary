using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using FoodDiary.Development.Mcp.Protocol;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Wiki;

public sealed class SqliteContextSearchReader {
    internal const string ExplicitSourceReason = "explicit source in identifier list";
    private static readonly Regex CamelBoundary = new(
        @"(?<left>[\p{Ll}\p{N}])(?<right>[\p{Lu}])",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex Separators = new(
        @"[_./\\-]+",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex Terms = new(
        @"[\p{L}\p{N}][\p{L}\p{N}_-]*",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex HyphenatedIdentifier = new(
        @"\p{L}{2,}(?:-\p{L}{2,})+",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex TestPath = new(
        @"(^|/)(?:tests?|[^/]+\.tests?)(/|$)|\.(?:spec|test)\.(?:ts|js|mjs|cjs)$|(^|/)test_\w+\.py$",
        RegexOptions.Compiled | RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex InterfacePath = new(
        @"/I[A-Z][^/]*\.cs$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex CompanionPath = new(
        @"\.[^./\\]+\.cs$",
        RegexOptions.Compiled | RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex McpIntent = new(
        @"(^|\W)mcp(\W|$)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly Regex ExplicitIdentifier = new(
        @"\b[A-Za-z][A-Za-z0-9_]{5,}\b",
        RegexOptions.Compiled | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
        TimeSpan.FromMilliseconds(100));
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly string _databasePath;
    private readonly string _policyPath;
    private readonly Lock _policyGate = new();
    private readonly OrderedDictionary<string, WikiContextSearchResult> _recent = [with(StringComparer.Ordinal)];
    private ProjectionMetadata? _recentProjection;
    private string? _policyText;
    private RankingPolicy? _policy;

    public SqliteContextSearchReader(string repositoryRoot) {
        ArgumentException.ThrowIfNullOrWhiteSpace(repositoryRoot);
        _databasePath = Path.Combine(
            repositoryRoot,
            ".artifacts",
            "llm-wiki",
            "code-graph",
            "code-graph.sqlite");
        _policyPath = Path.Combine(
            repositoryRoot,
            ".llm-wiki",
            "policies",
            "context-search-ranking.json");
    }

    [ExcludeFromCodeCoverage]
    public Task<WikiContextSearchResult> SearchAsync(
        string query,
        int limit,
        string changeType,
        string? module,
        IReadOnlyList<string>? scopePaths,
        CancellationToken cancellationToken,
        string? expectedChangeSetFingerprint = null,
        bool allowBackendOnly = false) =>
        SearchCoreAsync(query, limit, changeType, module, scopePaths, cancellationToken, expectedChangeSetFingerprint, batch: null, allowBackendOnly);

    public async Task<IReadOnlyList<WikiContextSearchResult>> SearchBatchAsync(
        IReadOnlyList<(string Query, int Limit, string ChangeType)> requests,
        CancellationToken cancellationToken,
        string? expectedChangeSetFingerprint = null) {
        ArgumentNullException.ThrowIfNull(requests);
        cancellationToken.ThrowIfCancellationRequested();
        foreach ((string query, int limit, _) in requests) {
            ArgumentException.ThrowIfNullOrWhiteSpace(query, nameof(requests));
            ArgumentOutOfRangeException.ThrowIfLessThan(limit, 1, nameof(requests));
        }
        if (requests.Count == 0) { return []; }
        List<WikiContextSearchResult> results = [with(requests.Count)];
        BatchContext? batch = null;
        SqliteConnection connection = new(new SqliteConnectionStringBuilder {
            DataSource = _databasePath,
            Mode = SqliteOpenMode.ReadOnly,
            Pooling = false,
            DefaultTimeout = 2,
        }.ToString());
        await using IAsyncDisposable connectionDisposal = connection;
        SqliteTransaction? transaction = null;
        try {
            try {
                if (File.Exists(_databasePath)) {
                    await connection.OpenAsync(cancellationToken);
                    SqliteCommand cache = connection.CreateCommand();
                    await using IAsyncDisposable cacheDisposal = cache;
                    cache.CommandText = "PRAGMA cache_size = -65536;";
                    await cache.ExecuteNonQueryAsync(cancellationToken);
                    transaction = connection.BeginTransaction(deferred: true);
                    ProjectionMetadata metadata = await ReadMetadataAsync(connection, cancellationToken, transaction);
                    batch = new BatchContext(connection, transaction, metadata, new Lazy<RankingPolicy>(ReadPolicy));
                }
            } catch (SqliteException) {
                // Let the ordinary reader preserve its exact per-query unavailable
                // states when a batch snapshot cannot be prepared.
                if (transaction is not null) { await transaction.DisposeAsync(); }
                transaction = null;
                await connection.CloseAsync();
            }
            // Only identical requests inside this pinned read can skip validation entirely.
            // On fallback each search opens its own connection and checks freshness again.
            Dictionary<(string Query, int Limit, string ChangeType), WikiContextSearchResult>? completed =
                batch is not null && requests.Count > 1 ? [] : null;
            foreach ((string Query, int Limit, string ChangeType) request in requests) {
                cancellationToken.ThrowIfCancellationRequested();
                if (completed is not null && completed.TryGetValue(request, out WikiContextSearchResult? previous)) {
                    results.Add(previous with { QueryDurationMilliseconds = 0 });
                    continue;
                }
                WikiContextSearchResult result = await SearchCoreAsync(
                    request.Query, request.Limit, request.ChangeType, module: null, scopePaths: null,
                    cancellationToken, expectedChangeSetFingerprint, batch, allowBackendOnly: false);
                if (completed is not null && result.Ready) {
                    completed[request] = result;
                }
                results.Add(result);
            }
            return results;
        } finally {
            if (transaction is not null) { await transaction.DisposeAsync(); }
        }
    }

    private sealed record BatchContext(
        SqliteConnection Connection,
        SqliteTransaction Transaction,
        ProjectionMetadata Metadata,
        Lazy<RankingPolicy> Policy);

    private async Task<WikiContextSearchResult> SearchCoreAsync(
        string query, int limit, string changeType, string? module, IReadOnlyList<string>? scopePaths,
        CancellationToken cancellationToken, string? expectedChangeSetFingerprint, BatchContext? batch, bool allowBackendOnly) {
        ArgumentException.ThrowIfNullOrWhiteSpace(query);
        ArgumentOutOfRangeException.ThrowIfLessThan(limit, 1);
        var stopwatch = Stopwatch.StartNew();
        SqliteConnection? ownedConnection = null;
        SqliteTransaction? ownedTransaction = null;
        try {
            if (batch is null && !File.Exists(_databasePath)) {
                return Unavailable("database-missing", stopwatch);
            }

            RankingPolicy policy = batch?.Policy.Value ?? ReadPolicy();
            // Terms only depend on the query and policy. The ranking additionally
            // needs a matching projection in this request's read transaction.
            string? rankingKey = null;
            WikiContextSearchResult? previous = null;
            ProjectionMetadata? previousProjection = null;
            if (limit <= 20 && !string.IsNullOrWhiteSpace(expectedChangeSetFingerprint)) {
                string[] keyParts = [changeType, query, limit.ToString(CultureInfo.InvariantCulture), module ?? "", .. scopePaths ?? []];
                rankingKey = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(keyParts, JsonOptions)));
                lock (_policyGate) {
                    if (ReferenceEquals(_policy, policy) && _recent.TryGetValue(rankingKey, out previous)) {
                        previousProjection = _recentProjection;
                    }
                }
            }
            SearchTerms? prepared = previous is null ? PrepareTerms(query, policy) : null;
            IReadOnlyList<string> queryTerms = previous?.QueryTerms ?? prepared!.Query;
            if (queryTerms.Count == 0) {
                return Unavailable("query-has-no-search-terms", stopwatch, queryTerms);
            }

            string connectionString = new SqliteConnectionStringBuilder {
                DataSource = _databasePath,
                Mode = SqliteOpenMode.ReadOnly,
                Pooling = true,
                DefaultTimeout = 2,
            }.ToString();
            ownedConnection = batch is null ? new(connectionString) : null;
            SqliteConnection connection = batch?.Connection ?? ownedConnection!;
            if (batch is null) {
                await connection.OpenAsync(cancellationToken);
                ownedTransaction = connection.BeginTransaction(deferred: true);
            }
            SqliteTransaction transaction = batch?.Transaction ?? ownedTransaction!;
            ProjectionMetadata projection = batch?.Metadata ?? await ReadMetadataAsync(connection, cancellationToken, transaction);
            (string? fingerprint, string? updatedAtUtc, int indexedDocuments, string? changeSetFingerprint,
                string? gitHead, bool hasCompactFeatures, bool typeScriptComplete) = projection;
            if (string.IsNullOrWhiteSpace(fingerprint) ||
                indexedDocuments == 0 ||
                string.IsNullOrWhiteSpace(changeSetFingerprint) ||
                string.IsNullOrWhiteSpace(gitHead)) {
                return Unavailable(
                    "fts-projection-not-ready",
                    stopwatch,
                    queryTerms,
                    indexedDocuments,
                    fingerprint,
                    updatedAtUtc,
                    changeSetFingerprint,
                    gitHead);
            }
            if (!string.IsNullOrWhiteSpace(expectedChangeSetFingerprint) &&
                !string.Equals(
                    changeSetFingerprint,
                    expectedChangeSetFingerprint,
                    StringComparison.Ordinal)) {
                return Unavailable(
                    "snapshot-mismatch",
                    stopwatch,
                    queryTerms,
                    indexedDocuments,
                    fingerprint,
                    updatedAtUtc,
                    changeSetFingerprint,
                    gitHead);
            }

            if (!typeScriptComplete && (string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase) ||
                (!allowBackendOnly && string.Equals(changeType, "Any", StringComparison.OrdinalIgnoreCase)))) {
                return Unavailable("typescript-projection-incomplete", stopwatch, queryTerms,
                    indexedDocuments, fingerprint, updatedAtUtc, changeSetFingerprint, gitHead);
            }

            if (previous is not null && previousProjection == projection) {
                cancellationToken.ThrowIfCancellationRequested();
                return previous with { QueryDurationMilliseconds = ElapsedMilliseconds(stopwatch) };
            }
            prepared ??= PrepareTerms(query, policy);
            int candidateLimit = policy.CandidatePoolLimit;
            string[] sourceFiles = ExplicitSourceFiles(query, changeType, module, scopePaths, prepared.Ranking);
            List<RawCandidate> rawCandidates = await ReadCandidatesAsync(
                connection,
                query,
                queryTerms,
                prepared.Direct,
                prepared.Ranking,
                changeType,
                candidateLimit,
                policy.IdentityCandidatePoolLimit,
                cancellationToken, hasCompactFeatures, transaction);
            // Route and consumer records can crowd the source out of all OR pools.
            // Recall bounded Angular basenames without treating them as explicit files.
            bool canProbeAngular = scopePaths is null or { Count: 0 } && string.IsNullOrEmpty(module) &&
                !prepared.Ranking.Contains("test", StringComparer.Ordinal) && !RequestsGuidance(prepared.Ranking) &&
                prepared.NegativeRoles.Count == 0 && changeType.ToLowerInvariant() is "any" or "frontend";
            bool frontendProbe = canProbeAngular && prepared.Direct.Any(term => term is "angular" or "frontend" or "ssr" or "routes");
            bool templateProbe = canProbeAngular && prepared.Ranking.Any(term => term is "template" or "html");
            string[] probes = sourceFiles;
            if ((frontendProbe || templateProbe) && sourceFiles.Length == 0) {
                List<string> names = [];
                if (frontendProbe && prepared.Direct.Contains("ssr", StringComparer.Ordinal)) { names.Add("server.ts"); }
                if (frontendProbe && prepared.Direct.Any(term => term is "routes" or "routing" or "service" or "ssr")) {
                    names.AddRange(prepared.Direct.Where(term => term.Length >= 3 && term.All(char.IsAsciiLetterLower))
                        .Take(8).Select(term => term + ".service.ts"));
                }
                if (templateProbe) {
                    names.AddRange(prepared.Ranking.Where(term => term.Length >= 3 && char.IsAsciiLetterLower(term[0]) &&
                        term.All(c => char.IsAsciiLetterLower(c) || char.IsAsciiDigit(c) || c == '-') &&
                        term is not ("template" or "html" or "page")).Take(8).Select(term => term + ".html"));
                }
                probes = [.. names.Where(name => !rawCandidates.Any(item => item.RecordType is "code" &&
                    string.Equals(Path.GetFileName(item.Path), name, StringComparison.OrdinalIgnoreCase)))];
            }
            if (probes.Length > 0) {
                await RecallSourceFilesAsync(connection, transaction, rawCandidates, probes, cancellationToken);
            }
            WikiContextSearchCandidate[] candidates = Rank(
                rawCandidates,
                query,
                queryTerms,
                prepared.Direct,
                prepared.Ranking,
                prepared.NegativeRoles,
                sourceFiles,
                frontendProbe,
                limit,
                candidateLimit,
                changeType,
                module,
                scopePaths,
                policy);
            var result = new WikiContextSearchResult(
                Authority: "sqlite-derived",
                Reader: "in-process-microsoft-data-sqlite",
                Ready: true,
                IndexedDocuments: indexedDocuments,
                Fingerprint: fingerprint,
                UpdatedAtUtc: updatedAtUtc,
                ChangeSetFingerprint: changeSetFingerprint,
                GitHead: gitHead,
                Fresh: !string.IsNullOrWhiteSpace(expectedChangeSetFingerprint),
                QueryTerms: Array.AsReadOnly(prepared.Query),
                Candidates: Array.AsReadOnly(candidates),
                QueryDurationMilliseconds: ElapsedMilliseconds(stopwatch));
            if (rankingKey is not null && !string.IsNullOrWhiteSpace(updatedAtUtc) && candidates.Length > 0) {
                lock (_policyGate) {
                    if (ReferenceEquals(_policy, policy)) {
                        if (_recentProjection != projection) {
                            _recent.Clear();
                        } else if (_recent.Count >= 32 && !_recent.ContainsKey(rankingKey)) {
                            // Evict one old ranking without dropping the other anchors of a flow.
                            _recent.RemoveAt(0);
                        }
                        _recentProjection = projection;
                        _recent[rankingKey] = result;
                    }
                }
            }
            return result;
        } catch (OperationCanceledException) {
            throw;
        } catch (SqliteException exception) {
            return Unavailable(
                $"sqlite-error-{exception.SqliteErrorCode.ToString(CultureInfo.InvariantCulture)}",
                stopwatch);
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException or InvalidDataException) {
            return Unavailable("context-search-configuration-unavailable", stopwatch);
        } finally {
            if (ownedTransaction is not null) { await ownedTransaction.DisposeAsync(); }
            if (ownedConnection is not null) { await ownedConnection.DisposeAsync(); }
            stopwatch.Stop();
        }
    }

    private sealed record ProjectionMetadata(
        string? Fingerprint,
        string? UpdatedAtUtc,
        int IndexedDocuments,
        string? ChangeSetFingerprint,
        string? GitHead,
        bool HasCompactFeatures,
        bool TypeScriptComplete);

    // FTS5 maintains one small docsize row per document, in the same transaction.
    // COUNT(*) on the virtual table walks the full corpus, including document bodies.
    private static async Task<string> DocumentCountSourceAsync(SqliteCommand command, CancellationToken cancellationToken) {
        command.CommandText = """
            SELECT EXISTS(SELECT 1 FROM pragma_table_list('context_search_docsize') WHERE type = 'shadow');
            """;
        return await command.ExecuteScalarAsync(cancellationToken) is 1L ? "context_search_docsize" : "context_search";
    }

    [ExcludeFromCodeCoverage]
    private static async Task<ProjectionMetadata> ReadMetadataAsync(
        SqliteConnection connection,
        CancellationToken cancellationToken,
        SqliteTransaction transaction) {
        SqliteCommand command = connection.CreateCommand();
        command.Transaction = transaction;
        await using IAsyncDisposable commandDisposal = command;
        command.CommandTimeout = 2;
        string documentSource = await DocumentCountSourceAsync(command, cancellationToken);
        command.CommandText = $"""
            SELECT
                (SELECT value FROM metadata WHERE key = 'context_search_fingerprint'),
                (SELECT value FROM metadata WHERE key = 'context_search_updated_at_utc'),
                (SELECT COUNT(*) FROM {documentSource}),
                (SELECT value FROM metadata WHERE key = 'change_set_fingerprint'),
                (SELECT value FROM metadata WHERE key = 'change_set_git_head'),
                EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'context_search_features'),
                EXISTS(SELECT 1 FROM metadata WHERE key = 'typescript_projection_complete' AND value = 'true');
            """;
        SqliteDataReader reader = await command
            .ExecuteReaderAsync(cancellationToken);
        await using IAsyncDisposable readerDisposal = reader;
        if (!await reader.ReadAsync(cancellationToken)) {
            return new ProjectionMetadata(Fingerprint: null, UpdatedAtUtc: null, IndexedDocuments: 0,
                ChangeSetFingerprint: null, GitHead: null, HasCompactFeatures: false, TypeScriptComplete: false);
        }
        return new ProjectionMetadata(
            reader.IsDBNull(0) ? null : reader.GetString(0),
            reader.IsDBNull(1) ? null : reader.GetString(1),
            reader.GetInt32(2),
            reader.IsDBNull(3) ? null : reader.GetString(3),
            reader.IsDBNull(4) ? null : reader.GetString(4),
            reader.GetBoolean(5),
            reader.GetBoolean(6));
    }

    [ExcludeFromCodeCoverage]
    private static async Task<List<RawCandidate>> ReadCandidatesAsync(
        SqliteConnection connection,
        string query,
        IReadOnlyList<string> queryTerms,
        IReadOnlyList<string> directQueryTerms,
        IReadOnlyList<string> rankingTerms,
        string changeType,
        int candidateLimit,
        int identityCandidateLimit,
        CancellationToken cancellationToken,
        bool hasCompactFeatures,
        SqliteTransaction? transaction = null) {
        // Short acronyms such as EF and AI must not match EffectiveFrom or Aisle.
        string match = string.Join(
            " OR ",
            queryTerms.Select(term => $"\"{term.Replace("\"", "\"\"", StringComparison.Ordinal)}\"{(term.Length > 2 ? "*" : string.Empty)}"));
        List<RawCandidate> candidates = [];
        // The ordinary projection keeps paths outside FTS content so recalling
        // matches need not materialize every source body before applying limits.
        // Older/minimal SQLite projections and missing feature rows retain the
        // same path evidence through the original FTS column.
        string candidatePath = hasCompactFeatures ? "COALESCE(features.path, context_search.path)" : "context_search.path";
        string featureJoin = hasCompactFeatures
            ? "LEFT JOIN context_search_features features ON features.context_rowid = context_search.rowid"
            : string.Empty;
        {
            SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            await using IAsyncDisposable commandDisposal = command;
            command.CommandTimeout = 2;
            command.CommandText = $"""
                WITH lexical_matches AS MATERIALIZED (
                    SELECT {candidatePath} path, context_search.rowid source_ordinal,
                        bm25(context_search, 0.0, 0.0, 6.0, 0.0, 0.0, 4.0, 1.0) lexical_rank
                    FROM context_search
                    {featureJoin}
                    WHERE context_search MATCH $match
                ), initial_candidates AS MATERIALIZED (
                    SELECT * FROM lexical_matches ORDER BY lexical_rank, path, source_ordinal LIMIT $limit
                ), distinct_paths AS (
                    SELECT source_ordinal, path, lexical_rank,
                        ROW_NUMBER() OVER (PARTITION BY path ORDER BY lexical_rank, source_ordinal) path_ordinal
                    FROM lexical_matches
                ), distinct_candidates AS (
                    SELECT path, source_ordinal, lexical_rank FROM distinct_paths
                    WHERE path_ordinal = 1 ORDER BY lexical_rank, path LIMIT $limit
                ), pooled_candidates AS (
                    SELECT 0 pool_ordinal, * FROM initial_candidates
                    UNION ALL
                    SELECT 1 pool_ordinal, path, source_ordinal, lexical_rank FROM distinct_candidates
                    WHERE path NOT IN (SELECT path FROM initial_candidates)
                )
                SELECT record_type, record_key, context_search.path, source_path,
                    COALESCE(category, ''), COALESCE(title, ''), pooled_candidates.lexical_rank
                FROM pooled_candidates
                CROSS JOIN context_search ON context_search.rowid = source_ordinal
                ORDER BY pool_ordinal, lexical_rank, pooled_candidates.path, source_ordinal;
                """;
            command.Parameters.AddWithValue("$match", match);
            command.Parameters.AddWithValue("$limit", candidateLimit);
            SqliteDataReader reader = await command
                .ExecuteReaderAsync(cancellationToken);
            await using IAsyncDisposable readerDisposal = reader;
            while (await reader.ReadAsync(cancellationToken)) {
                candidates.Add(new RawCandidate(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetString(4),
                    reader.GetString(5),
                    reader.GetDouble(6)));
            }
        }

        string identityMatch = string.Join(
            " OR ",
            queryTerms.Where(term => !queryTerms.Any(other => !string.Equals(other, term, StringComparison.Ordinal) &&
                term.StartsWith(other, StringComparison.Ordinal))).SelectMany(term => {
                    string escaped = term.Replace("\"", "\"\"", StringComparison.Ordinal);
                    string suffix = term.Length > 2 ? "*" : string.Empty;
                    return new[] { $"path : \"{escaped}\"{suffix}", $"title : \"{escaped}\"{suffix}" };
                }));
        {
            SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            await using IAsyncDisposable commandDisposal = command;
            command.CommandTimeout = 2;
            command.CommandText = $"""
                WITH recalled AS MATERIALIZED (
                    SELECT context_search.rowid source_ordinal, {candidatePath} path,
                        bm25(context_search, 0.0, 0.0, 6.0, 0.0, 0.0, 4.0, 1.0) lexical_rank
                    FROM context_search
                    {featureJoin}
                    WHERE context_search MATCH $match
                    ORDER BY lexical_rank, path LIMIT $limit
                )
                SELECT search.record_type, search.record_key, search.path, search.source_path,
                    COALESCE(search.category, ''), COALESCE(search.title, ''), recalled.lexical_rank
                FROM recalled
                CROSS JOIN context_search search ON search.rowid = source_ordinal
                ORDER BY lexical_rank, recalled.path;
                """;
            command.Parameters.AddWithValue("$match", identityMatch);
            command.Parameters.AddWithValue("$limit", identityCandidateLimit);
            SqliteDataReader reader = await command
                .ExecuteReaderAsync(cancellationToken);
            await using IAsyncDisposable readerDisposal = reader;
            var candidateIndexes = candidates
                .Select((candidate, index) => new { Key = CandidateKey(candidate), Index = index })
                .ToDictionary(item => item.Key, item => item.Index, StringComparer.Ordinal);
            while (await reader.ReadAsync(cancellationToken)) {
                RawCandidate candidate = new(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetString(4),
                    reader.GetString(5),
                    reader.GetDouble(6));
                string key = CandidateKey(candidate);
                if (candidateIndexes.TryAdd(key, candidates.Count)) {
                    candidates.Add(candidate);
                }
            }
        }
        // Score identity rows without reading full source documents. Include every tie
        // at the cutoff so the real source path and rowid still decide the order.
        // Orphan identities and duplicate paths can leave too few eligible results.
        // In that case include all lower scores before choosing the final pool.
        const string identitySql = """
            WITH matched AS MATERIALIZED (
                SELECT context_search_identity.rowid source_ordinal,
                    bm25(context_search_identity, 6.0, 4.0) lexical_rank
                FROM context_search_identity
                WHERE context_search_identity MATCH $match
            ), cutoff AS MATERIALIZED (
                SELECT MAX(lexical_rank) score FROM (
                    SELECT lexical_rank FROM matched ORDER BY lexical_rank LIMIT $window
                )
            ), leading AS MATERIALIZED (
                SELECT source_ordinal, lexical_rank, search.path
                FROM matched CROSS JOIN context_search search ON search.rowid = source_ordinal
                WHERE lexical_rank <= (SELECT score FROM cutoff)
            ), eligible AS (
                SELECT * FROM leading
                UNION ALL
                SELECT source_ordinal, lexical_rank, search.path
                FROM matched CROSS JOIN context_search search ON search.rowid = source_ordinal
                WHERE lexical_rank > (SELECT score FROM cutoff)
                    AND (SELECT COUNT(DISTINCT CASE WHEN $distinctPaths THEN path ELSE source_ordinal END) FROM leading) < $limit
            ), representatives AS (
                SELECT *, ROW_NUMBER() OVER (
                    PARTITION BY CASE WHEN $distinctPaths THEN path ELSE source_ordinal END
                    ORDER BY lexical_rank, source_ordinal
                ) path_rank FROM eligible
            ), recalled AS MATERIALIZED (
                SELECT * FROM representatives WHERE path_rank = 1 ORDER BY lexical_rank, path, source_ordinal LIMIT $limit
            )
            SELECT search.record_type, search.record_key, search.path, search.source_path,
                COALESCE(search.category, ''), COALESCE(search.title, ''), recalled.lexical_rank
            FROM recalled CROSS JOIN context_search search ON search.rowid = source_ordinal
            ORDER BY lexical_rank, recalled.path, source_ordinal;
            """;
        {
            SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            await using IAsyncDisposable commandDisposal = command;
            command.CommandTimeout = 2;
            command.CommandText = identitySql;
            command.Parameters.AddWithValue("$window", identityCandidateLimit);
            command.Parameters.AddWithValue("$distinctPaths", value: false);
            command.Parameters.AddWithValue("$match", identityMatch);
            command.Parameters.AddWithValue("$limit", identityCandidateLimit);
            SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
            await using IAsyncDisposable readerDisposal = reader;
            var candidateKeys = candidates.Select(CandidateKey).ToHashSet(StringComparer.Ordinal);
            while (await reader.ReadAsync(cancellationToken)) {
                RawCandidate candidate = new(
                    reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3),
                    reader.GetString(4), reader.GetString(5), reader.GetDouble(6));
                if (candidateKeys.Add(CandidateKey(candidate))) {
                    candidates.Add(candidate);
                }
            }
        }
        // The compact identity index splits "ISyncStore" into "ISync Store".
        // Pair the port prefix with its role, and let plurals recall singular names.
        static string PairTerm(string term, bool port) {
            string stem = term is [.., 's'] ? GetEnglishMorphologicalVariants(term).FirstOrDefault() ?? term : term;
            string literal = stem.Replace("\"", "\"\"", StringComparison.Ordinal);
            string match = port ? $"(\"{literal}\"* OR \"i{literal}\"*)" : $"\"{literal}\"*";
            // "day"* includes "days", but "entry"* does not include "entries".
            return term.StartsWith(stem, StringComparison.Ordinal)
                ? match
                : $"({match} OR \"{term.Replace("\"", "\"\"", StringComparison.Ordinal)}\"*)";
        }
        string[] compoundPairs = [.. directQueryTerms.Take(Math.Max(0, directQueryTerms.Count - 1))
            .Select((term, index) => (Term: term, Next: directQueryTerms[index + 1]))
            .Where(pair => pair.Term.Length >= 3 && pair.Next.Length >= 3)
            .Select(pair => $"({PairTerm(pair.Term, port: true)} AND {PairTerm(pair.Next, port: false)})")
            .Take(8)];
        if (compoundPairs.Length > 0) {
            SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            await using IAsyncDisposable commandDisposal = command;
            command.CommandTimeout = 2;
            command.CommandText = identitySql;
            // Several records can describe one file, so allow the wider lexical pool first.
            command.Parameters.AddWithValue("$window", Math.Max(identityCandidateLimit, candidateLimit));
            command.Parameters.AddWithValue("$distinctPaths", value: true);
            command.Parameters.AddWithValue("$match", string.Join(" OR ", compoundPairs));
            command.Parameters.AddWithValue("$limit", identityCandidateLimit);
            SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
            await using IAsyncDisposable readerDisposal = reader;
            List<RawCandidate> compounds = [];
            while (await reader.ReadAsync(cancellationToken)) {
                compounds.Add(new RawCandidate(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                    reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetDouble(6)));
            }
            var recalledPaths = candidates.Select(candidate => NormalizePath(candidate.Path).ToLowerInvariant()).ToHashSet(StringComparer.Ordinal);
            foreach (RawCandidate compound in compounds) {
                if (recalledPaths.Add(NormalizePath(compound.Path).ToLowerInvariant())) {
                    candidates.Add(compound);
                }
            }
        }
        // Long instruction files can disappear from the broad OR pool. Recall
        // guides that contain every explicitly named subject before ranking.
        string[] guidanceSubjects = RequestsGuidance(rankingTerms)
            ? [.. Regex.Matches(query, @"\b[A-Z][A-Za-z0-9]{3,}\b", RegexOptions.CultureInvariant,
                TimeSpan.FromMilliseconds(100)).Select(match => match.Value.ToLowerInvariant())
                .Where(queryTerms.Contains).Distinct(StringComparer.Ordinal).Take(8)]
            : [];
        // C# bodies contain identifiers, not log text. Recall the first symptom
        // of a mixed report only with both subjects and a logging token.
        bool workerIncident = IsWorkerIncident(directQueryTerms, rankingTerms);
        bool diagnostic = workerIncident || (!RequestsGuidance(rankingTerms) && !rankingTerms.Contains("test", StringComparer.Ordinal) &&
            directQueryTerms.Count >= 3 &&
            directQueryTerms.Take(2).All(term => term.Length >= 3 && term.All(char.IsAsciiLetterLower)) &&
            directQueryTerms.Skip(2).Take(4).Any(term => term is "paused" or "stalled" or "failed" ||
                term.EndsWith("exception", StringComparison.Ordinal)));
        // FTS tokenizes selectors on hyphens. Check the exact field in the compact
        // payload before LIMIT. The body also contains normalized search text.
        bool consumerLookup = !diagnostic && !RequestsGuidance(rankingTerms) &&
            !rankingTerms.Contains("test", StringComparer.Ordinal) && changeType.ToLowerInvariant() is "any" or "frontend" &&
            rankingTerms.Any(term => term is "consumer" or "consumers" or "usage" or "usages" or "references" or "uses" or "used" ||
                term.StartsWith("использу", StringComparison.Ordinal));
        string[] consumers = consumerLookup
            ? [.. directQueryTerms.Where(term => Regex.IsMatch(term, @"^[a-z0-9]+component$|^[a-z0-9]+(?:-[a-z0-9]+)+$",
                RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100))).Take(8)]
            : [];
        if (guidanceSubjects.Length > 0 || diagnostic || consumers.Length > 0) {
            SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            await using IAsyncDisposable commandDisposal = command;
            command.CommandTimeout = 2;
            command.CommandText = """
                SELECT record_type, record_key, path, source_path,
                    COALESCE(category, ''), COALESCE(title, ''),
                    bm25(context_search, 0.0, 0.0, 6.0, 0.0, 0.0, 4.0, 1.0) lexical_rank
                FROM context_search
                WHERE context_search MATCH $match AND record_type = $kind
                    AND (record_type <> 'query-document' OR (category = 'frontend-contracts' AND title LIKE 'consumer:%'
                        AND EXISTS (SELECT 1 FROM json_each($consumers) target WHERE CASE WHEN instr(target.value, '-') > 0
                            THEN instr(body, '"selector":"' || target.value || '"') > 0
                            ELSE instr(lower(title), 'consumer:' || target.value || ':') = 1 END)))
                ORDER BY lexical_rank, path
                LIMIT $limit;
                """;
            (string subjectMatch, string subjectKind, int subjectLimit) = (consumers.Length, diagnostic) switch {
                ( > 0, _) => (string.Join(" OR ", consumers.Select(term => term.Contains('-', StringComparison.Ordinal)
                    ? $"body : \"selector {term}\"" : $"title : \"consumer {term}\"")), "query-document", candidateLimit),
                (_, true) when workerIncident => ("body : ((Intake OR GetUpdates OR \"Dead Letter\" OR TerminalFailure) AND (LogWarning OR LogError OR LogCritical))",
                    "code", Math.Min(identityCandidateLimit, 8)),
                (_, true) => ($"body : (\"{directQueryTerms[0]}\" AND \"{directQueryTerms[1]}\" AND (LogWarning OR LogError OR LogCritical))",
                    "code", Math.Min(identityCandidateLimit, 8)),
                _ => (string.Join(" AND ", guidanceSubjects.Select(term => $"body : \"{term}\"*")), "agent-guide", identityCandidateLimit),
            };
            command.Parameters.AddWithValue("$match", subjectMatch);
            command.Parameters.AddWithValue("$kind", subjectKind);
            command.Parameters.AddWithValue("$consumers", JsonSerializer.Serialize(consumers));
            command.Parameters.AddWithValue("$limit", subjectLimit);
            SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
            await using IAsyncDisposable readerDisposal = reader;
            List<RawCandidate> recalled = [];
            while (await reader.ReadAsync(cancellationToken)) {
                recalled.Add(new RawCandidate(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                    reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetDouble(6), BodySubjectMatch: true));
            }
            var recalledKeys = recalled.Select(CandidateKey).ToHashSet(StringComparer.Ordinal);
            candidates.RemoveAll(candidate => recalledKeys.Contains(CandidateKey(candidate)));
            candidates.InsertRange(0, recalled);
        }
        string[] runtimeSuffixes = [];
        if (directQueryTerms.Any(term => term is "node" or "javascript" or "mjs")) {
            runtimeSuffixes = [".mjs", ".js", ".cjs"];
        } else if (!McpIntent.IsMatch(query) &&
            directQueryTerms.Any(term => term is "powershell" or "pwsh" or "ps1")) {
            runtimeSuffixes = [".ps1"];
        }
        if (runtimeSuffixes.Length > 0) {
            bool useExtensions = hasCompactFeatures && await HasExtensionProjectionAsync(connection, transaction, cancellationToken);
            HashSet<string> runtimeCandidateKeys = [with(StringComparer.Ordinal)];
            List<RawCandidate> runtimeCandidatesToPrepend = [];
            foreach (string suffix in runtimeSuffixes) {
                SqliteCommand command = connection.CreateCommand();
                command.Transaction = transaction;
                await using IAsyncDisposable commandDisposal = command;
                command.CommandTimeout = 2;
                command.CommandText = useExtensions ? """
                    SELECT s.record_type, s.record_key, s.path, s.source_path,
                        COALESCE(s.category, ''), COALESCE(s.title, ''), 0.0 lexical_rank
                    FROM context_search_features f CROSS JOIN context_search s ON s.rowid = f.context_rowid
                    WHERE f.extension = $extension AND f.path GLOB $suffix
                    ORDER BY f.path, f.context_rowid;
                    """ : """
                    SELECT record_type, record_key, path, source_path,
                        COALESCE(category, ''), COALESCE(title, ''), 0.0 lexical_rank
                    FROM context_search
                    WHERE context_search.path GLOB $suffix
                    ORDER BY context_search.path;
                    """;
                if (useExtensions) { command.Parameters.AddWithValue("$extension", suffix); }
                command.Parameters.AddWithValue("$suffix", $"*{suffix}");
                SqliteDataReader reader = await command
                    .ExecuteReaderAsync(cancellationToken);
                await using IAsyncDisposable readerDisposal = reader;
                while (await reader.ReadAsync(cancellationToken)) {
                    RawCandidate candidate = new(
                        reader.GetString(0),
                        reader.GetString(1),
                        reader.GetString(2),
                        reader.GetString(3),
                        reader.GetString(4),
                        reader.GetString(5),
                        reader.GetDouble(6));
                    if (runtimeCandidateKeys.Add(CandidateKey(candidate))) {
                        runtimeCandidatesToPrepend.Add(candidate);
                    }
                }
            }
            candidates.RemoveAll(candidate => runtimeCandidateKeys.Contains(CandidateKey(candidate)));
            candidates.InsertRange(0, runtimeCandidatesToPrepend);
        }
        return candidates;
    }

    // A planned .cs file anchors an architecture review. A directory or module
    // scope, on the other hand, must still guide selection of the owning source.
    private static string[] ExplicitSourceFiles(
        string query, string changeType, string? module, IReadOnlyList<string>? scopePaths, string[] rankingTerms) {
        if (!string.IsNullOrEmpty(module) || scopePaths is { Count: > 1 } ||
            rankingTerms.Contains("test", StringComparer.Ordinal)) { return []; }
        string[] words = query.Trim().Split([' ', ',', '\t', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries);
        if (words.Length is < 2 or > 20) { return []; }
        string kind = changeType.ToLowerInvariant();
        if (kind is "any" or "frontend" && scopePaths is null or { Count: 0 } &&
            words.All(word => char.IsAsciiLetterOrDigit(word[0]) && word.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '-') &&
                Path.GetExtension(word).ToLowerInvariant() is ".html" or ".css" or ".scss" or ".ts" &&
                !word.EndsWith(".spec.ts", StringComparison.OrdinalIgnoreCase) && !word.EndsWith(".test.ts", StringComparison.OrdinalIgnoreCase))) {
            return [.. words.Distinct(StringComparer.OrdinalIgnoreCase)];
        }
        if (kind is not ("any" or "backend" or "database" or "api") ||
            (scopePaths is [string scope] && !scope.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))) { return []; }
        for (int i = 0; i < words.Length; i++) {
            string name = words[i].EndsWith(".cs", StringComparison.OrdinalIgnoreCase) ? words[i][..^3] : words[i];
            if (name.Length == 0 || name[0] is not (>= 'A' and <= 'Z') ||
                !name.All(char.IsAsciiLetterOrDigit) || !CamelBoundary.IsMatch(name)) { return []; }
            words[i] = name + ".cs";
        }
        string[] files = [.. words.Distinct(StringComparer.OrdinalIgnoreCase)];
        return files.Length >= 2 ? files : [];
    }

    // Each explicit file has its own FTS path probe. A broad OR search can
    // otherwise lose even an exact basename to more frequent terms. Two
    // paths suffice to detect ambiguity, even when the caller requests one.
    private static async Task RecallSourceFilesAsync(
        SqliteConnection connection, SqliteTransaction? transaction, List<RawCandidate> candidates,
        string[] files, CancellationToken cancellationToken) {
        SqliteCommand command = connection.CreateCommand();
        command.Transaction = transaction;
        await using IAsyncDisposable commandDisposal = command;
        command.CommandTimeout = 2;
        command.CommandText = """
            SELECT record_key, path, source_path, COALESCE(category, ''), COALESCE(title, '')
            FROM context_search
            WHERE context_search MATCH $match AND record_type = 'code'
                AND ('/' || path) LIKE '%/' || $file
            ORDER BY path, rowid LIMIT 2;
            """;
        SqliteParameter match = command.Parameters.Add("$match", SqliteType.Text);
        SqliteParameter file = command.Parameters.Add("$file", SqliteType.Text);
        var keys = candidates.Select(CandidateKey).ToHashSet(StringComparer.Ordinal);
        foreach (string name in files) {
            match.Value = $"path : \"{name}\"";
            file.Value = name;
            SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
            await using IAsyncDisposable readerDisposal = reader;
            while (await reader.ReadAsync(cancellationToken)) {
                RawCandidate candidate = new("code", reader.GetString(0), reader.GetString(1), reader.GetString(2),
                    reader.GetString(3), reader.GetString(4), 0);
                if (keys.Add(CandidateKey(candidate))) { candidates.Add(candidate); }
            }
        }
    }

    // Legacy projections can have paths only, or lack some of the compact rows.
    // Only pay for this check on queries asking for an entire script runtime.
    private static async Task<bool> HasExtensionProjectionAsync(
        SqliteConnection connection, SqliteTransaction? transaction, CancellationToken cancellationToken) {
        SqliteCommand command = connection.CreateCommand();
        command.Transaction = transaction;
        await using IAsyncDisposable commandDisposal = command;
        command.CommandTimeout = 2;
        string documentSource = await DocumentCountSourceAsync(command, cancellationToken);
        command.CommandText = $"""
            SELECT EXISTS(SELECT 1 FROM pragma_table_info('context_search_features') WHERE name = 'extension')
                AND (SELECT COUNT(*) FROM context_search_features) = (SELECT COUNT(*) FROM {documentSource});
            """;
        return await command.ExecuteScalarAsync(cancellationToken) is 1L;
    }

    private static string CandidateKey(RawCandidate candidate) =>
        $"{candidate.RecordType}\0{candidate.RecordKey}\0{candidate.Path}";

    private static bool RequestsGuidance(IReadOnlyList<string> rankingTerms) {
        HashSet<string> terms = [with(rankingTerms, StringComparer.Ordinal)];
        return terms.Overlaps(["agent", "agents", "guide", "guidance", "instruction", "instructions"]) ||
            (terms.Overlaps(["policy", "rule", "rules"]) &&
                terms.Overlaps(["repository", "project", "module", "convention", "access", "readonly"]));
    }

    // A mixed intake and delivery incident needs evidence from both workers.
    // Its leading terms alone often identify an unrelated HTTP client.
    private static bool IsWorkerIncident(IReadOnlyList<string> direct, IReadOnlyList<string> ranking) =>
        !RequestsGuidance(ranking) && !ranking.Contains("test", StringComparer.Ordinal) &&
        direct.Any(term => term is "polling" or "intake") &&
        (direct.Any(term => term is "deadletter" or "terminalfailure") ||
            (direct.Contains("dead", StringComparer.Ordinal) && direct.Contains("letter", StringComparer.Ordinal)));

    private static WikiContextSearchCandidate[] Rank(
        IReadOnlyList<RawCandidate> candidates,
        string query,
        IReadOnlyList<string> queryTerms,
        IReadOnlyList<string> directQueryTerms,
        IReadOnlyList<string> rankingTerms,
        IReadOnlyList<HashSet<string>> negativeRoleGroups,
        string[] sourceFiles,
        bool frontendProbe,
        int limit,
        int candidateLimit,
        string changeType,
        string? module,
        IReadOnlyList<string>? scopePaths,
        RankingPolicy policy) {
        string normalizedQuery = ExpandSearchText(query).ToLowerInvariant();
        string moduleTerm = module?.ToLowerInvariant() ?? string.Empty;
        string[] normalizedScopes = [.. (scopePaths ?? [])
            .Where(path => !string.IsNullOrWhiteSpace(path))
            .Select(path => NormalizePath(path).ToLowerInvariant())];
        HashSet<string> terms = [with(rankingTerms, StringComparer.Ordinal)];
        bool requestsGuidance = RequestsGuidance(rankingTerms);
        bool workerIncident = IsWorkerIncident(directQueryTerms, rankingTerms);
        HashSet<string> directTerms = [with(directQueryTerms, StringComparer.Ordinal)];
        StructuralRoleBoost[] applicableStructuralRoleBoosts = [.. (policy.StructuralRoleBoosts ?? []).Where(boost => {
            HashSet<string> eligibleTerms = boost.DirectOnly ? directTerms : terms;
            return (boost.ChangeTypes is not { Length: > 0 } || boost.ChangeTypes.Any(value =>
                    string.Equals(value, changeType, StringComparison.OrdinalIgnoreCase))) &&
                boost.ExcludedQueryTerms?.Any(term => eligibleTerms.Contains(term.ToLowerInvariant())) != true &&
                (boost.QueryTerms?.Count(term => eligibleTerms.Contains(term.ToLowerInvariant())) ?? 0) >= boost.MinimumMatches;
        })];
        bool requestsDomainRole = applicableStructuralRoleBoosts.Any(boost =>
            boost.QueryTerms?.Any(term => policy.GenericAffinities.DomainIntentTerms.Contains(term, StringComparer.Ordinal)) != true &&
            boost.PathPrefixes?.Any(prefix => NormalizePath(prefix).StartsWith("fooddiary.domain/", StringComparison.OrdinalIgnoreCase)) == true);
        var directTermVariants = directTerms.ToDictionary(term => term, GetEnglishMorphologicalVariants, StringComparer.Ordinal);
        // Keep literal terms independent and count alternative stems as a single match per source word.
        var variantSources = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (string source in directQueryTerms) {
            foreach (string variant in directTermVariants[source]) {
                if (!directTerms.Contains(variant)) {
                    variantSources.TryAdd(variant, source);
                }
            }
        }
        bool explicitlyRequestsTest = terms.Contains("test");
        bool explicitlyRequestsMcp = McpIntent.IsMatch(query);
        bool browserSpec = directTerms.Overlaps(["playwright", "e2e"]) &&
            !directTerms.Overlaps(["config", "configuration", "fixture", "fixtures", "runner", "setup"]);
        bool stronglyRequestsTest = browserSpec || (explicitlyRequestsTest &&
            (string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) ||
                (string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase) &&
                    directTerms.Contains("tests")) ||
                Regex.IsMatch(query.Trim(), @"^(?:(?:какие|найти|найди|покажи)\s+тесты|(?:which|what|find|show)\s+tests)(?=\s|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100))));
        Dictionary<string, int> testSubjectWeights;
        if (stronglyRequestsTest) {
            testSubjectWeights = GetTestIdentityWeights(directQueryTerms, candidates, policy.DirectFileNameAffinity);
        } else {
            testSubjectWeights = [with(StringComparer.Ordinal)];
        }
        string[] normalizedDirectTerms = [.. directQueryTerms.Select(term =>
            new string([.. term.Where(char.IsLetterOrDigit)]))];
        GenericAffinities genericAffinity = policy.GenericAffinities;
        bool domainIntent = genericAffinity.DomainIntentTerms.Any(term => terms.Contains(term.ToLowerInvariant()));
        bool hasAdminIntent = rankingTerms.Any(term => policy.AdminIntentTerms.Any(intent =>
            term.StartsWith(intent, StringComparison.Ordinal)));
        bool excludesInfrastructureIntent = genericAffinity.InfrastructureExcludedIntentTerms
            .Any(term => terms.Contains(term.ToLowerInvariant()));
        string[] requestedRoleTerms = [.. genericAffinity.RoleTerms.Where(term => {
            string normalizedTerm = term.ToLowerInvariant();
            return (normalizedTerm is not ("consumer" or "consumers") || terms.Contains("powershell")) &&
                terms.Contains(normalizedTerm);
        })];
        Dictionary<IReadOnlyList<string>, int> genericIntentCounts = [];
        int CountGenericIntent(IReadOnlyList<string> intentTerms) {
            if (!genericIntentCounts.TryGetValue(intentTerms, out int count)) {
                count = intentTerms.Count(term => terms.Contains(term.ToLowerInvariant()));
                genericIntentCounts.Add(intentTerms, count);
            }
            return count;
        }
        IdentityBoost[] applicableIdentityBoosts = [.. policy.IdentityBoosts.Where(boost => {
            HashSet<string> eligibleTerms = boost.DirectOnly ? directTerms : terms;
            return !(explicitlyRequestsMcp && string.Equals(boost.Id, "explicit-powershell-file-intent", StringComparison.Ordinal)) &&
                (boost.ChangeTypes is not { Length: > 0 } || boost.ChangeTypes.Any(value =>
                    string.Equals(value, changeType, StringComparison.OrdinalIgnoreCase))) &&
                boost.ExcludedQueryTerms?.Any(term => eligibleTerms.Contains(term.ToLowerInvariant())) != true &&
                boost.QueryTerms.Count(term => eligibleTerms.Contains(term.ToLowerInvariant())) >= boost.MinimumMatches;
        })];
        PathBoost[] applicablePathBoosts = [.. policy.PathBoosts.Where(boost => {
            HashSet<string> eligibleTerms = boost.DirectOnly ? directTerms : terms;
            return boost.ExcludedQueryTerms?.Any(term => eligibleTerms.Contains(term.ToLowerInvariant())) != true &&
                boost.QueryTerms.Count(term => eligibleTerms.Contains(term.ToLowerInvariant())) >= boost.MinimumMatches;
        })];
        bool requestsDocumentation = policy.DocumentationImplementationPenalty.RequestTerms
            .Any(term => terms.Contains(term.ToLowerInvariant()));
        bool implicitImplementationIntent = string.Equals(changeType, "Any", StringComparison.OrdinalIgnoreCase) &&
            new[] {
                genericAffinity.DomainIntentTerms, genericAffinity.ApiIntentTerms,
                genericAffinity.DatabaseIntentTerms, genericAffinity.IntegrationIntentTerms,
            }.Any(intentTerms => intentTerms.Any(term => terms.Contains(term.ToLowerInvariant())));
        implicitImplementationIntent |= string.Equals(changeType, "Any", StringComparison.OrdinalIgnoreCase) &&
            !excludesInfrastructureIntent &&
            CountGenericIntent(genericAffinity.InfrastructureIntentTerms) >= genericAffinity.InfrastructureMinimumMatches;
        bool penalizeImplementationDocumentation = !requestsDocumentation &&
            (implicitImplementationIntent || policy.DocumentationImplementationPenalty.ChangeTypes.Any(candidateChangeType =>
                string.Equals(candidateChangeType, changeType, StringComparison.OrdinalIgnoreCase)));
        string trimmedQuery = query.Trim();
        Match memberLookup = Regex.Match(trimmedQuery,
            @"^(?<type>[A-Z][a-zA-Z0-9_]+)(?:\.|\s+)(?<member>[A-Z][a-zA-Z0-9_]+)(?:\(\))?$",
            RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture, TimeSpan.FromMilliseconds(100));
        string? declaringType = memberLookup.Success && CamelBoundary.IsMatch(memberLookup.Groups["type"].Value)
            ? memberLookup.Groups["type"].Value : null;
        bool requestsDeclaredSymbolIdentity = Regex.IsMatch(trimmedQuery, @"^[A-Za-z_$][\w$]*$", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)) &&
            Regex.IsMatch(trimmedQuery, @"[a-z][A-Z]", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        ConversationalAffinity? conversation = policy.ConversationalAffinity;
        bool conversational = conversation is not null && query.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length >= conversation.MinimumWords &&
            (query.Contains('?', StringComparison.Ordinal) || Regex.IsMatch(query, @"^(?:where|find|locate|which|где|как|какие|найди|нужно|хочу)\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)));
        bool frontendIntent = conversational && (Regex.IsMatch(query, @"frontend|browser|on the client|client.*(?:api|recovery)|клиент|браузер", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)) ||
            (terms.Contains("interceptor") && terms.Contains("http")));
        bool backendIntent = conversational && Regex.IsMatch(query, @"backend|сервер", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        bool wikiIntent = conversational && terms.Overlaps(["wiki", "вики"]);
        Dictionary<string, int> subjectWeights = [with(StringComparer.Ordinal)];
        if (conversational) {
            string[] candidateIdentities = [.. candidates.Select(candidate => new string([.. ExpandSearchText(Path.GetFileName(candidate.Path)).Where(char.IsLetterOrDigit)]))];
            foreach (string term in terms.Where(term => (term.Length >= 3 || string.Equals(term, "ai", StringComparison.Ordinal)) && term.All(character => character is >= 'a' and <= 'z') &&
                !conversation!.ExcludedTerms.Contains(term, StringComparer.Ordinal))) {
                int count = candidateIdentities.Count(identity => identity.Contains(term, StringComparison.OrdinalIgnoreCase));
                if (count > 0) { subjectWeights[term] = Math.Max(0, conversation!.ScorePerSubject - (conversation.FrequencyPenalty * (int)Math.Floor(Math.Log2(count + 1)))); }
            }
        }
        List<RankedCandidate> ranked = [];
        Dictionary<string, int> subjectMatches = [with(StringComparer.Ordinal)];
        bool preserveSubjects = normalizedScopes.Length == 0 && moduleTerm.Length == 0 &&
            negativeRoleGroups.Count == 0 && !requestsGuidance && !frontendIntent && !wikiIntent &&
            (string.Equals(changeType, "Any", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase));
        Dictionary<RawCandidate, (int Score, string Reason)>? namedSources =
            preserveSubjects && !explicitlyRequestsTest && !conversational && !requestsDocumentation &&
            string.Equals(changeType, "Any", StringComparison.OrdinalIgnoreCase)
            ? NamedSources(trimmedQuery, candidates) : null;
        if (sourceFiles.Length > 0) {
            // The same two words can also denote a type and a member. Keep
            // member lookup unless both words name production sources.
            var positions = sourceFiles.Select((file, index) => (file, index))
                .ToDictionary(pair => pair.file, pair => pair.index, StringComparer.OrdinalIgnoreCase);
            HashSet<int> found = [];
            namedSources ??= [with(ReferenceEqualityComparer.Instance)];
            foreach (RawCandidate item in candidates) {
                if (item.RecordType is "code" && !TestPath.IsMatch(item.Path) &&
                    positions.TryGetValue(Path.GetFileName(item.Path), out int position)) {
                    found.Add(position);
                    namedSources[item] = (700_000 - (2 * position), ExplicitSourceReason);
                }
            }
            if (found.Count >= 2) { declaringType = null; }
        }
        bool workflow = directTerms.Contains("github") && directTerms.Overlaps(["actions", "workflow", "workflows", "yml", "yaml"]);
        bool styles = directTerms.Overlaps(["scss", "css", "style", "styles", "stylesheet", "padding", "margin"]) ||
            directTerms.Any(term => term.StartsWith("стил", StringComparison.Ordinal) || term.StartsWith("отступ", StringComparison.Ordinal));
        string[] sourceWords = trimmedQuery.Split([' ', ',', '\t', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries);
        HashSet<string> sourceNames = [with(sourceWords, StringComparer.OrdinalIgnoreCase)];
        bool frontendFiles = (string.Equals(changeType, "Any", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase)) &&
            !backendIntent && !requestsGuidance && !wikiIntent;
        bool template = terms.Overlaps(["template", "html"]);
        bool angularView = frontendFiles && !explicitlyRequestsTest && !browserSpec && !styles && !template &&
            !string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) && !requestsDocumentation &&
            !terms.Overlaps(["api", "backend", "service", "handler", "query", "command", "session", "lib", "model", "state", "facade", "logic", "логика", "логики"]);
        bool viewIntent = terms.Overlaps(["form", "component", "angular"]);
        bool controlTemplate = !styles && !requestsDocumentation && !terms.Overlaps([
            "ts", "typescript", "spec", "scss", "css", "styles", "component", "facade", "state", "service", "api", "backend", "controller", "handler", "query", "command"]);
        bool featureActivation = !explicitlyRequestsTest && !browserSpec && !requestsDocumentation &&
            !requestsGuidance && !wikiIntent && !frontendIntent && changeType.ToLowerInvariant() is "any" or "backend" or "api" &&
            directTerms.Overlaps(["rollout", "pilot", "enabled", "enable", "включается", "включить", "пилот"]);
        HashSet<string> componentNames = [with(
            directTerms.Where(term => term.Length > "component".Length && term.EndsWith("component", StringComparison.Ordinal)),
            StringComparer.OrdinalIgnoreCase)];
        bool pairComponents = componentNames.Count > 0 && frontendFiles && !explicitlyRequestsTest && !browserSpec &&
            !directTerms.Contains("spec") && (!styles || template);
        bool facadeIntent = frontendFiles && !explicitlyRequestsTest && !browserSpec &&
            !directTerms.Overlaps(["spec", "template", "html", "scss", "css", "styles"]);
        bool chartQuery = facadeIntent && preserveSubjects && !requestsDocumentation &&
            directTerms.Contains("chart") && directTerms.Any(term => term.EndsWith("queryhandler", StringComparison.Ordinal));
        HashSet<string> chartFacades = [with(StringComparer.Ordinal)];
        HashSet<string> namedComponents = [with(StringComparer.Ordinal)];
        HashSet<string> relatedDialogs = [with(StringComparer.Ordinal)];
        bool routeTest = explicitlyRequestsTest && terms.Overlaps(["app", "angular", "frontend"]) &&
            terms.Overlaps(["route", "routes", "routing"]);
        HashSet<string> subjectTerms = [with(directTerms, StringComparer.Ordinal)];
        foreach (string term in directTerms.Where(term => term is [.., 's'])) {
            subjectTerms.UnionWith(directTermVariants[term]);
        }
        HashSet<string>? styleSubjects = styles && !explicitlyRequestsTest && !browserSpec && !requestsDocumentation
            ? [with(StringComparer.Ordinal), .. terms, .. subjectTerms] : null;
        bool readIntent = changeType.ToLowerInvariant() is "backend" or "any" && !explicitlyRequestsTest &&
            !requestsDocumentation && !requestsGuidance && !frontendIntent && !wikiIntent && negativeRoleGroups.Count == 0 &&
            subjectTerms.Overlaps(["read", "get", "load", "fetch", "retrieve"]);
        // Expand only compact module roles here. FTS and the leading ranks keep the original query.
        HashSet<string> navigationRoleTerms = [with(terms, StringComparer.Ordinal)];
        if (terms.Contains("calculation")) { navigationRoleTerms.Add("calculator"); }
        if (terms.Contains("get") || terms.Contains("request")) { navigationRoleTerms.Add("query"); }
        if (terms.Overlaps(["api", "http", "endpoint", "controller"])) {
            navigationRoleTerms.UnionWith(["http", "controller", "mappings"]);
        }
        Dictionary<string, int> lexicalPathRanks = [with(StringComparer.Ordinal)];
        HashSet<string> compoundModules = [with(
            candidates.Where(candidate => NormalizePath(candidate.Path).StartsWith("Modules/", StringComparison.OrdinalIgnoreCase))
                .Select(candidate => GetRankingModuleIdentity(NormalizePath(candidate.Path).ToLowerInvariant()))
                .Where(moduleIdentity => moduleIdentity.Length >= policy.ModuleIdentityMinimumLength &&
                    CompoundModuleMention(moduleIdentity, directQueryTerms)),
            StringComparer.Ordinal)];
        foreach (RawCandidate candidate in candidates) {
            string path = NormalizePath(candidate.Path).ToLowerInvariant();
            lexicalPathRanks.TryAdd(path, lexicalPathRanks.Count);
            // Infer a chart facade only for an explicitly named query in its own module.
            if (chartQuery && candidate.RecordType is "code" && path.StartsWith("modules/", StringComparison.Ordinal) &&
                path.EndsWith("queryhandler.cs", StringComparison.Ordinal) &&
                path.Split('/', 4) is [_, string owner, "application", _] && directTerms.Contains(owner) &&
                directTerms.Contains(Path.GetFileNameWithoutExtension(path))) {
                chartFacades.Add(owner + "facade");
            }
            // Only declarations identify a template owner. Later lines contain references.
            if (componentNames.Count > 0 && candidate.RecordType is "code" &&
                path.EndsWith(".ts", StringComparison.Ordinal) && !path.EndsWith(".spec.ts", StringComparison.Ordinal)) {
                foreach (string name in candidate.Title.Split('\n', 2)[0].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)) {
                    if (!name.EndsWith("Component", StringComparison.Ordinal)) { continue; }
                    if (componentNames.Contains(name)) {
                        namedComponents.Add(path);
                    } else if (name.EndsWith("DialogComponent", StringComparison.Ordinal) &&
                        componentNames.Contains(name[..^"DialogComponent".Length] + "DrawerComponent")) {
                        relatedDialogs.Add(path);
                    }
                }
            }
        }
        for (int index = 0; index < candidates.Count; index++) {
            RawCandidate candidate = candidates[index];
            string normalizedPath = NormalizePath(candidate.Path).ToLowerInvariant();
            string[] selectorPaths = [.. GetRankingPathIdentities(normalizedPath).Where(selectorPath =>
                string.Equals(selectorPath, normalizedPath, StringComparison.Ordinal) || domainIntent || requestsDomainRole ||
                !selectorPath.StartsWith("fooddiary.domain/", StringComparison.Ordinal))];
            bool isTest = TestPath.IsMatch(normalizedPath);
            string fileName = Path.GetFileName(NormalizePath(candidate.Path));
            bool isExplicitTestCandidate = isTest ||
                (fileName.StartsWith("Test", StringComparison.OrdinalIgnoreCase) &&
                    Path.GetExtension(fileName) is ".cs" or ".ps1" or ".ts" or ".js" or ".mjs" or ".cjs");
            string normalizedTitle = ExpandSearchText(candidate.Title).ToLowerInvariant();
            List<string> reasons = ["SQLite FTS5 lexical match"];
            int score = candidateLimit - lexicalPathRanks[normalizedPath];
            if (candidate.RecordType is "query-document" && candidate.BodySubjectMatch) {
                string[] stem = fileName.ToLowerInvariant().Split('.', 2)[0].Split('-');
                score += 1400 + (stem.Length > 1 && stem.All(terms.Contains) ? 400 + (Math.Min(stem.Length, 4) * 100) : 0);
                reasons.Add("indexed component consumer");
            }
            if (normalizedPath.Contains(normalizedQuery, StringComparison.Ordinal) ||
                normalizedTitle.Contains(normalizedQuery, StringComparison.Ordinal)) {
                score += 80;
                reasons.Add("exact normalized query match");
            }
            if (moduleTerm.Length > 0 && normalizedPath.Contains(moduleTerm, StringComparison.Ordinal)) {
                score += 50;
                reasons.Add($"module {module}");
            }
            if (normalizedScopes.Any(scope =>
                normalizedPath.Equals(scope, StringComparison.Ordinal) ||
                normalizedPath.StartsWith($"{scope}/", StringComparison.Ordinal) ||
                scope.StartsWith($"{normalizedPath}/", StringComparison.Ordinal))) {
                score += 70;
                reasons.Add("planned scope affinity");
            }
            string searchablePath = ExpandSearchText(NormalizePath(candidate.Path)).ToLowerInvariant();
            string searchableIdentity = $"{searchablePath} {normalizedTitle}";
            string searchableFileIdentity =
                ExpandSearchText(Path.GetFileName(NormalizePath(candidate.Path))).ToLowerInvariant();
            HashSet<string> fileIdentityWords = [with(
                Terms.Matches(searchableFileIdentity).Select(match => match.Value),
                StringComparer.Ordinal)];
            // Mirror code-graph.mjs. Match an artifact by role and filename,
            // not a fixture, helper or handler that merely mentions it.
            if (candidate.RecordType is "code") {
                if (candidate.BodySubjectMatch && !isTest &&
                    (!workerIncident || directTerms.Any(term => term.Length >= 4 && fileIdentityWords.Contains(term)))) {
                    score += workerIncident ? 1200 : 500;
                    reasons.Add("diagnostic subjects with logging evidence");
                }
                bool isEndToEndSpec = browserSpec && normalizedPath.Contains("/e2e/", StringComparison.Ordinal) &&
                    normalizedPath.EndsWith(".spec.ts", StringComparison.Ordinal);
                if (isEndToEndSpec ||
                    (workflow && normalizedPath.StartsWith(".github/workflows/", StringComparison.Ordinal)) ||
                    (directTerms.Contains("dockerfile") && normalizedPath.EndsWith("/dockerfile", StringComparison.Ordinal))) {
                    int hits = terms.Count(term => term.Length >= 3 && !term.Contains('-', StringComparison.Ordinal) && fileIdentityWords.Contains(term));
                    if (!isEndToEndSpec || hits > 0) {
                        score += 500 + (150 * Math.Min(hits, 3));
                        reasons.Add("requested artifact kind");
                    }
                }
                if (normalizedPath.EndsWith(".py", StringComparison.Ordinal) && !isTest) {
                    string[] words = fileName[..^3].ToLowerInvariant().Split('_');
                    if (words.Length > 1 && words.All(terms.Contains)) {
                        if (!explicitlyRequestsTest) {
                            score += 500;
                            reasons.Add("complete script identity");
                        } else if (preserveSubjects && !requestsDocumentation) {
                            subjectMatches[candidate.Path] = 10;
                        }
                    }
                }
                if (frontendFiles && normalizedPath.StartsWith("fooddiary.web.client/", StringComparison.Ordinal) &&
                    Path.GetExtension(normalizedPath) is ".ts" or ".html" or ".scss" or ".css") {
                    bool spec = normalizedPath.EndsWith(".spec.ts", StringComparison.Ordinal);
                    bool stylesheet = Path.GetExtension(normalizedPath) is ".scss" or ".css";
                    string stemName = Path.GetFileNameWithoutExtension(normalizedPath);
                    if (spec) { stemName = stemName[..^5]; }
                    bool partialStyle = stylesheet && stemName is ['_', ..];
                    if (partialStyle) { stemName = stemName[1..]; }
                    string[] stemWords = stemName.Split('-', '.');
                    bool view = stemWords[^1] is "card" or "page" or "form" or "component";
                    bool control = controlTemplate && normalizedPath.EndsWith(".html", StringComparison.Ordinal) && stemWords.Length >= 3 &&
                        stemWords[^1] is "bar" or "button" or "input";
                    bool translated = !spec && (template || control || stylesheet || (view && stemWords.Length >= 3));
                    bool complete = translated ? stemWords.All(terms.Contains) : stemWords.All(directTerms.Contains);
                    string source = stylesheet || normalizedPath.EndsWith(".html", StringComparison.Ordinal)
                        ? Path.ChangeExtension(normalizedPath, ".ts") : normalizedPath;
                    bool relatedDialog = namedComponents.Count == 0 && relatedDialogs.Contains(source);
                    bool featurePage = stylesheet && !partialStyle && stemWords[^1] is "page" && stemWords.Length > 1 &&
                        styleSubjects is not null && stemWords[..^1].All(styleSubjects.Contains) &&
                        normalizedPath.Contains("/features/" + string.Join('-', stemWords[..^1]) + "/", StringComparison.Ordinal) &&
                        normalizedPath.EndsWith($"/{stemName}/{stemName}.scss", StringComparison.Ordinal);
                    if (!spec && !explicitlyRequestsTest && !browserSpec && !styles && !template && !requestsDocumentation && !directTerms.Contains("backend") &&
                        normalizedScopes.Length == 0 && moduleTerm.Length == 0 && negativeRoleGroups.Count == 0 &&
                        normalizedPath.EndsWith(".ts", StringComparison.Ordinal)) {
                        bool service = stemWords is [string subject, "service"] && sourceNames.Contains(subject);
                        bool facade = stemWords[^1] is "facade" && stemWords.Length > 1 &&
                            directTerms.Contains(string.Concat(stemWords[..^1]));
                        if (directTerms.Contains("ssr") && normalizedPath.EndsWith("/src/server.ts", StringComparison.Ordinal)) {
                            subjectMatches[candidate.Path] = 12;
                        } else if (service && directTerms.Contains("service") && frontendProbe) {
                            score += 200;
                            reasons.Add("complete Angular service name");
                        } else if (facade || (service && (frontendProbe || directTerms.Any(term => term.EndsWith("facade", StringComparison.Ordinal))))) {
                            subjectMatches[candidate.Path] = 10;
                        }
                    }
                    if (spec && (sourceNames.Contains(fileName) ||
                        (explicitlyRequestsTest && !browserSpec && stemWords.Length > 1 && complete) ||
                        (routeTest && stemName.EndsWith(".routes.integration", StringComparison.Ordinal) && (terms.Contains("integration") || complete)))) {
                        score += 700;
                        reasons.Add("named frontend test");
                    } else if (stylesheet && !isTest && !explicitlyRequestsTest && !browserSpec && !requestsDocumentation &&
                        ((styles && complete && stemWords.Length > 1) || (namedComponents.Contains(source) && (styles || !template)) ||
                         (featurePage && namedComponents.Count == 0 && !template))) {
                        int styleScore = complete || namedComponents.Contains(source) ? 1200 : 850;
                        score += styles ? styleScore : 160;
                        reasons.Add("named component styles");
                    } else if (stylesheet && !isTest && !partialStyle && styleSubjects is not null &&
                        IsRelatedComponentStyle(normalizedPath, stemWords, view, styleSubjects, namedComponents)) {
                        score += view ? 550 : 500;
                        reasons.Add("related component styles");
                    } else if (pairComponents && !isTest && normalizedPath.EndsWith(".html", StringComparison.Ordinal) &&
                        (namedComponents.Contains(source) || relatedDialog)) {
                        score += template ? 1200 : 250;
                        reasons.Add(relatedDialog ? "related dialog template" : "named component template");
                    } else if (pairComponents && !isTest && !stylesheet && relatedDialog) {
                        score += 500;
                        reasons.Add("related dialog source");
                    } else if (!isTest && !explicitlyRequestsTest && !browserSpec && complete &&
                        (control || (template && normalizedPath.EndsWith(".html", StringComparison.Ordinal)) ||
                         (!template && !styles && view && stemWords.Length > 1 && normalizedPath.EndsWith(".ts", StringComparison.Ordinal) &&
                          !normalizedPath.EndsWith(".d.ts", StringComparison.Ordinal)))) {
                        score += 500;
                        reasons.Add("named frontend view");
                    }
                }
                if (normalizedPath.EndsWith(".ts", StringComparison.Ordinal) && !isTest && !browserSpec) {
                    string facade = facadeIntent && normalizedPath.EndsWith(".facade.ts", StringComparison.Ordinal)
                        ? string.Concat(fileName[..^3].ToLowerInvariant().Split('.', '-')) : string.Empty;
                    bool declaresFacade = facade.Length > 0 &&
                        candidate.Title.Split('\n', 2)[0].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                            .Contains(facade, StringComparer.OrdinalIgnoreCase);
                    if (sourceNames.Contains(fileName) || namedComponents.Contains(normalizedPath) ||
                        (declaresFacade && directTerms.Contains(facade))) {
                        score += 700;
                        reasons.Add("named TypeScript source");
                    } else if (declaresFacade && chartFacades.Contains(facade)) {
                        score += 1000;
                        reasons.Add("chart facade in named query module");
                    } else if (angularView && namedComponents.Count == 0 && relatedDialogs.Count == 0 &&
                        normalizedPath.Contains("/components/", StringComparison.Ordinal)) {
                        string stem = fileName[..^3].ToLowerInvariant();
                        if (normalizedPath.EndsWith($"/{stem}/{stem}.ts", StringComparison.Ordinal) && stem.Split('-').All(terms.Contains) &&
                            (viewIntent || (stem.Contains('-', StringComparison.Ordinal) &&
                                terms.Any(term => normalizedPath.Contains($"/features/{term}/", StringComparison.Ordinal))))) {
                            score += 500;
                            reasons.Add("named component directory");
                        }
                    }
                }
            }
            string[] candidateParts = normalizedPath.Split('/', 4);
            string roleIdentity = string.Empty;
            if (candidateParts.Length == 4 && string.Equals(candidateParts[0], "modules", StringComparison.Ordinal) &&
                string.Equals(candidateParts[2], "application", StringComparison.Ordinal) && !TestPath.IsMatch(normalizedPath)) {
                if (normalizedPath.EndsWith("queryhandler.cs", StringComparison.Ordinal)) {
                    roleIdentity = "read service reader readservice";
                } else if (normalizedPath.EndsWith("commandhandler.cs", StringComparison.Ordinal)) {
                    roleIdentity = "service";
                }
            }
            string searchableFileRoleIdentity = $"{searchableFileIdentity} {roleIdentity}";
            if (roleIdentity.Length > 0 && normalizedPath.EndsWith("queryhandler.cs", StringComparison.Ordinal)) {
                string stem = normalizedPath[..^"queryhandler.cs".Length];
                if (stem is [.., 's'] && !stem.EndsWith("status", StringComparison.Ordinal) && !stem.EndsWith("ss", StringComparison.Ordinal) &&
                    !stem.EndsWith("ids", StringComparison.Ordinal)) {
                    searchableFileRoleIdentity += " collection";
                }
            }
            if (conversational) {
                string subjectIdentity = new([.. searchableFileIdentity.Where(char.IsLetterOrDigit)]);
                int subjectScore = Math.Min(conversation!.MaximumSubjectScore, subjectWeights.Where(pair => subjectIdentity.Contains(pair.Key, StringComparison.Ordinal)).Sum(pair => pair.Value));
                score += subjectScore;
                if (subjectScore > 0) { reasons.Add("conversational subject identity affinity"); }
                bool frontendSource = normalizedPath.StartsWith("fooddiary.web.client/", StringComparison.Ordinal);
                if (!wikiIntent && frontendIntent && frontendSource) { score += conversation.LayerScore; reasons.Add("requested frontend source"); }
                if (!wikiIntent && frontendIntent && !backendIntent && frontendSource && terms.Overlaps(["request", "requests", "api", "http"]) &&
                    (normalizedPath.EndsWith(".service.ts", StringComparison.Ordinal) || normalizedPath.EndsWith(".interceptor.ts", StringComparison.Ordinal))) {
                    score += conversation.LayerScore; reasons.Add("requested frontend transport implementation");
                }
                if (!wikiIntent && backendIntent && !frontendIntent && frontendSource) { score -= conversation.LayerScore; reasons.Add("backend intent excludes frontend source"); }
                if (!isTest && !isExplicitTestCandidate && !wikiIntent && !frontendIntent && (backendIntent || terms.Overlaps(["query", "command"])) && searchableFileIdentity.Contains("handler", StringComparison.Ordinal) &&
                    !terms.Overlaps(["validator", "repository", "controller", "domain", "entity"])) { score += conversation.RoleScore; reasons.Add("application flow handler"); }
                if (wikiIntent && normalizedPath.StartsWith(".llm-wiki/tools/", StringComparison.Ordinal)) {
                    score += isExplicitTestCandidate ? -conversation.LayerScore : conversation.RoleScore;
                    reasons.Add("wiki capability tool role");
                }
            }
            string topLevelModuleIdentity = GetRankingModuleIdentity(normalizedPath);
            int moduleIdentityTermCount = string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase) &&
                !normalizedPath.StartsWith("fooddiary.web.client/", StringComparison.Ordinal)
                ? policy.ModuleIdentityLeadingTermCount : policy.ModuleIdentityAffinityLeadingTermCount;
            bool namedRegistration = !isTest && !string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase) &&
                directTerms.Contains("dependency") && directTerms.Contains("injection") &&
                new[] { "registration.cs", "dependencyinjection.cs", "servicecollectionextensions.cs" }.Any(suffix => normalizedPath.EndsWith(suffix, StringComparison.Ordinal)) &&
                topLevelModuleIdentity.Length >= 3 && normalizedDirectTerms.Contains(topLevelModuleIdentity, StringComparer.Ordinal);
            if (namedRegistration || compoundModules.Contains(topLevelModuleIdentity) || (compoundModules.Count == 0 && topLevelModuleIdentity.Length >= policy.ModuleIdentityMinimumLength &&
                normalizedDirectTerms.Take(moduleIdentityTermCount).Contains(
                    topLevelModuleIdentity,
                    StringComparer.Ordinal))) {
                score += policy.ModuleIdentityScore;
                reasons.Add($"exact module identity {topLevelModuleIdentity}");
            }
            string[] identityMatches = [.. queryTerms.Where(term =>
                term.Length >= policy.PathTermAffinity.MinimumTermLength &&
                searchableIdentity.Contains(term, StringComparison.Ordinal))];
            var matchedSources = new HashSet<string>(StringComparer.Ordinal);
            string[] pathMatches = [.. identityMatches.Where(term =>
                !variantSources.TryGetValue(term, out string? source) || matchedSources.Add(source))];
            if (normalizedPath.Contains("admin", StringComparison.Ordinal) &&
                !hasAdminIntent &&
                identityMatches.Length < policy.UnrequestedAdminPenaltyExemptionMatches) {
                score -= policy.UnrequestedAdminPenalty;
                reasons.Add("admin candidate penalty without admin intent");
            }
            bool matchedRankingPolicy = false;
            int identityScore = Math.Min(
                pathMatches.Length * policy.PathTermAffinity.ScorePerMatch,
                policy.PathTermAffinity.MaximumScore);
            if (identityScore > 0) {
                score += identityScore;
                reasons.Add($"path/title affinity {string.Join(", ", pathMatches)}");
            }
            string[] directFileNameMatches = [.. directTerms.Where(term =>
                (term.Length >= policy.DirectFileNameAffinity.MinimumTermLength ||
                    (term.Length >= 2 && term.All(char.IsLetterOrDigit) && term.Any(char.IsLetter) && term.Any(char.IsDigit))) &&
                (searchableFileIdentity.Contains(term, StringComparison.Ordinal) ||
                    directTermVariants[term].Any(fileIdentityWords.Contains)))];
            int directFileNameScore = Math.Min(
                directFileNameMatches.Length * policy.DirectFileNameAffinity.ScorePerMatch,
                policy.DirectFileNameAffinity.MaximumScore);
            if (directFileNameScore > 0) {
                score += directFileNameScore;
                reasons.Add($"direct file-name affinity {string.Join(", ", directFileNameMatches)}");
            }
            string[] explicitRoleMatches = [.. requestedRoleTerms.Where(term =>
                fileIdentityWords.Contains(term.ToLowerInvariant()))];
            int explicitRoleScore = Math.Min(
                explicitRoleMatches.Sum(term => genericAffinity.RoleScoreOverrides?.TryGetValue(
                    term,
                    out int overrideScore) == true
                    ? overrideScore
                    : genericAffinity.RoleScorePerMatch),
                genericAffinity.MaximumRoleScore);
            if (explicitRoleScore > 0) {
                score += explicitRoleScore;
                reasons.Add($"generic file-role affinity {string.Join(", ", explicitRoleMatches)}");
            }
            void ApplyGenericPathAffinity(
                string id,
                IReadOnlyList<string> intentTerms,
                IReadOnlyList<string> pathValues,
                int value,
                bool suffix = false,
                int minimumMatches = 1) {
                int intentMatchCount = CountGenericIntent(intentTerms);
                bool intentMatched = intentMatchCount >= minimumMatches;
                bool pathMatched = pathValues.Any(pathValue => suffix
                    ? normalizedPath.EndsWith(pathValue.ToLowerInvariant(), StringComparison.Ordinal)
                    : selectorPaths.Any(selectorPath => selectorPath.Contains(
                        NormalizePath(pathValue).ToLowerInvariant(),
                        StringComparison.Ordinal)));
                if (!intentMatched || !pathMatched || value == 0) {
                    return;
                }
                score += value;
                reasons.Add($"generic {id} affinity");
            }
            void ApplyChangeTypePathAffinity(
                string id,
                string expectedType,
                IReadOnlyList<string> pathValues,
                int value) {
                if (!string.Equals(changeType, expectedType, StringComparison.OrdinalIgnoreCase) ||
                    !pathValues.Any(pathValue => selectorPaths.Any(selectorPath => selectorPath.Contains(
                        NormalizePath(pathValue).ToLowerInvariant(),
                        StringComparison.Ordinal)))) {
                    return;
                }
                score += value;
                reasons.Add($"generic {id} affinity");
            }
            if (!string.Equals(changeType, "Database", StringComparison.OrdinalIgnoreCase)) {
                ApplyGenericPathAffinity(
                    "domain-layer",
                    genericAffinity.DomainIntentTerms,
                    genericAffinity.DomainPathPrefixes,
                    genericAffinity.DomainScore);
            }
            ApplyGenericPathAffinity(
                "api-layer",
                genericAffinity.ApiIntentTerms,
                genericAffinity.ApiPathFragments,
                genericAffinity.ApiScore);
            ApplyGenericPathAffinity(
                "database-layer",
                genericAffinity.DatabaseIntentTerms,
                genericAffinity.DatabasePathFragments,
                genericAffinity.DatabaseScore);
            ApplyChangeTypePathAffinity(
                "api-change-type",
                "Api",
                genericAffinity.ApiPathFragments,
                genericAffinity.ApiScore);
            ApplyChangeTypePathAffinity(
                "database-change-type",
                "Database",
                genericAffinity.DatabasePathFragments,
                genericAffinity.DatabaseScore);
            ApplyGenericPathAffinity(
                "admin-scope",
                genericAffinity.AdminIntentTerms,
                genericAffinity.AdminPathFragments,
                genericAffinity.AdminScore);
            ApplyGenericPathAffinity(
                "integration-layer",
                genericAffinity.IntegrationIntentTerms,
                genericAffinity.IntegrationPathPrefixes,
                genericAffinity.IntegrationScore);
            // Moving a provider under its owner must not add a second layer bonus.
            bool excludesInfrastructureAffinity = excludesInfrastructureIntent ||
                (normalizedPath.StartsWith("modules/", StringComparison.Ordinal) &&
                    selectorPaths.Any(path => path.StartsWith("fooddiary.integrations/", StringComparison.Ordinal)));
            if (!excludesInfrastructureAffinity) {
                ApplyGenericPathAffinity(
                    "infrastructure-layer",
                    genericAffinity.InfrastructureIntentTerms,
                    genericAffinity.InfrastructurePathFragments,
                    genericAffinity.InfrastructureScore,
                    minimumMatches: genericAffinity.InfrastructureMinimumMatches);
            }
            ApplyGenericPathAffinity(
                "node-runtime",
                genericAffinity.NodeIntentTerms,
                genericAffinity.NodePathSuffixes,
                genericAffinity.NodeScore,
                suffix: true);
            if (!explicitlyRequestsMcp) {
                ApplyGenericPathAffinity(
                    "powershell-runtime",
                    genericAffinity.PowershellIntentTerms,
                    genericAffinity.PowershellPathSuffixes,
                    genericAffinity.PowershellScore,
                    suffix: true);
            }
            if (!string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) &&
                !terms.Contains("how") &&
                !explicitlyRequestsMcp) {
                ApplyGenericPathAffinity(
                    "wiki-tooling",
                    genericAffinity.WikiToolIntentTerms,
                    genericAffinity.WikiToolPathPrefixes,
                    genericAffinity.WikiToolScore);
            }
            if (isExplicitTestCandidate && stronglyRequestsTest) {
                int subjectScore = Math.Min(
                    directFileNameMatches.Sum(term => testSubjectWeights.GetValueOrDefault(term)),
                    policy.DirectFileNameAffinity.MaximumScore);
                score += subjectScore;
                if (subjectScore > 0) {
                    reasons.Add(FormattableString.Invariant($"direct test-subject specificity {subjectScore}"));
                }
                int explicitTestScore = Math.Min(
                    identityMatches.Length * policy.ExplicitTestAffinity.ScorePerMatch,
                    policy.ExplicitTestAffinity.MaximumScore);
                score += explicitTestScore;
                if (explicitTestScore > 0) {
                    reasons.Add($"explicit test behavior affinity {identityMatches.Length} terms");
                }
            }
            if (!isExplicitTestCandidate && stronglyRequestsTest) {
                score -= policy.ExplicitTestAffinity.NonTestPenalty;
                reasons.Add("production candidate penalty for explicit test intent");
            }
            foreach (IdentityBoost boost in applicableIdentityBoosts) {
                if (string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) &&
                    isTest &&
                    !boost.Id.Contains("test", StringComparison.OrdinalIgnoreCase)) {
                    continue;
                }
                string eligibleIdentity = boost.IdentityScope?.ToLowerInvariant() switch {
                    "file" => searchableFileRoleIdentity,
                    "identity" => searchableIdentity,
                    _ => searchablePath,
                };
                int identityMatchesBoost = boost.IdentityTerms.Count(term =>
                    eligibleIdentity.Contains(term.ToLowerInvariant(), StringComparison.Ordinal));
                if (identityMatchesBoost >= Math.Max(1, boost.MinimumIdentityMatches)) {
                    score += boost.Score;
                    matchedRankingPolicy |= string.Equals(
                        boost.IdentityScope,
                        "file",
                        StringComparison.OrdinalIgnoreCase);
                    reasons.Add($"ranking policy {boost.Id}");
                }
            }
            foreach (StructuralRoleBoost boost in applicableStructuralRoleBoosts) {
                if ((boost.ExcludeTests && isTest) ||
                    (boost.RecordTypes is { Length: > 0 } && !boost.RecordTypes.Any(recordType =>
                        string.Equals(recordType, candidate.RecordType, StringComparison.OrdinalIgnoreCase))) ||
                    (boost.PathPrefixes is { Length: > 0 } && !boost.PathPrefixes.Any(prefix =>
                        selectorPaths.Any(selectorPath => selectorPath.StartsWith(NormalizePath(prefix).ToLowerInvariant(), StringComparison.Ordinal)))) ||
                    (boost.ExcludedPathPrefixes is { Length: > 0 } && boost.ExcludedPathPrefixes.Any(prefix =>
                        selectorPaths.Any(selectorPath => selectorPath.StartsWith(NormalizePath(prefix).ToLowerInvariant(), StringComparison.Ordinal)))) ||
                    (boost.PathSuffixes is { Length: > 0 } && !boost.PathSuffixes.Any(suffix =>
                        normalizedPath.EndsWith(suffix.ToLowerInvariant(), StringComparison.Ordinal)))) {
                    continue;
                }
                string eligibleIdentity = boost.IdentityScope?.ToLowerInvariant() switch {
                    "file" => searchableFileRoleIdentity,
                    "identity" => searchableIdentity,
                    _ => searchablePath,
                };
                int candidateMatches = boost.CandidateTerms?.Count(term =>
                    eligibleIdentity.Contains(term.ToLowerInvariant(), StringComparison.Ordinal)) ?? 0;
                int minimumAffinityTermLength = boost.MinimumAffinityTermLength ??
                    policy.PathTermAffinity.MinimumTermLength;
                HashSet<string> affinityQueryTerms = boost.AffinityDirectOnly ? directTerms : terms;
                string[] queryIdentityMatches = [.. affinityQueryTerms.Where(term =>
                    term.Length >= minimumAffinityTermLength &&
                    eligibleIdentity.Contains(term, StringComparison.Ordinal))];
                if (candidateMatches < boost.MinimumCandidateMatches ||
                    queryIdentityMatches.Length < boost.MinimumQueryIdentityMatches) {
                    continue;
                }
                int variableScore = Math.Min(
                    queryIdentityMatches.Length * boost.ScorePerQueryIdentityMatch,
                    boost.MaximumQueryIdentityScore ?? int.MaxValue);
                score += boost.Score + variableScore;
                matchedRankingPolicy = true;
                reasons.Add($"structural role {boost.Id} ({string.Join(", ", queryIdentityMatches)})");
            }
            foreach (PathBoost boost in applicablePathBoosts) {
                bool matchesPath = boost.PathPrefixes.Any(prefix =>
                    selectorPaths.Any(selectorPath => selectorPath.StartsWith(NormalizePath(prefix).ToLowerInvariant(), StringComparison.Ordinal)));
                if (matchesPath) {
                    score += boost.Score;
                    matchedRankingPolicy = true;
                    reasons.Add($"ranking policy {boost.Id}");
                }
            }
            if (matchedRankingPolicy) {
                string[] fileNameMatches = [.. rankingTerms
                    .Where(term =>
                        term.Length >= policy.MatchedPolicyFileNameAffinity.MinimumTermLength &&
                        searchableFileRoleIdentity.Contains(term, StringComparison.Ordinal))
                    .Distinct(StringComparer.Ordinal)];
                int roleAffinityScore = Math.Min(
                    fileNameMatches.Length * policy.MatchedPolicyFileNameAffinity.ScorePerMatch,
                    policy.MatchedPolicyFileNameAffinity.MaximumScore);
                if (roleAffinityScore > 0) {
                    score += roleAffinityScore;
                    reasons.Add($"matched-role file-name affinity {string.Join(", ", fileNameMatches)}");
                }
            }
            string fileStem = Path.GetFileNameWithoutExtension(NormalizePath(candidate.Path));
            string[] fileWords = [.. Terms.Matches(Separators.Replace(
                CamelBoundary.Replace(fileStem, "${left} ${right}"), " ").ToLowerInvariant())
                .Select(match => match.Value)];
            if (featureActivation && !isTest && normalizedPath.EndsWith("options.cs", StringComparison.Ordinal) &&
                fileWords.Length >= 3 && fileWords.All(term => term is "options" || terms.Contains(term))) {
                score += 500;
                reasons.Add("named feature activation options");
            }
            if (preserveSubjects && isTest == stronglyRequestsTest && normalizedPath.EndsWith(".cs", StringComparison.Ordinal) &&
                (isTest || directFileNameMatches.Length >= 2 || terms.Contains(topLevelModuleIdentity))) {
                bool port = InterfacePath.IsMatch(candidate.Path);
                string[] words = [.. fileWords.Where(word => word is not ("test" or "tests"))];
                if (port && words.Length > 0) { words[0] = words[0][1..]; }
                // Unit and integration suites can share the same subject in different projects.
                string[] subjectWords = isTest ? [.. words.Where(word => word is not "integration")] : words;
                if (subjectWords.Length >= 2 && ((isTest && subjectWords.All(terms.Contains)) ||
                    (string.Equals(words[0], topLevelModuleIdentity, StringComparison.Ordinal) &&
                     terms.Contains(topLevelModuleIdentity) && words.All(navigationRoleTerms.Contains)))) {
                    subjectMatches[candidate.Path] = (subjectWords.Length * 2) + 1;
                }
                int hits = words.Count(word => subjectTerms.Contains(word) ||
                    (port && terms.Contains(word) && directTerms.Any(term => term.Length >= 4 && word.StartsWith(term, StringComparison.Ordinal))));
                bool namedModule = subjectTerms.Contains(topLevelModuleIdentity) && words.Length > 0 &&
                    (string.Equals(words[0], topLevelModuleIdentity, StringComparison.Ordinal) ||
                     string.Equals(words[0] + "s", topLevelModuleIdentity, StringComparison.Ordinal));
                if (directFileNameMatches.Length >= 2 && hits >= 2 && (hits == words.Length || (hits + 1 == words.Length &&
                    (namedModule || candidate.Path.StartsWith("Shared/", StringComparison.Ordinal))))) {
                    subjectMatches[candidate.Path] = (hits * 2) + (hits == words.Length ? 1 : 0);
                }
            }
            // Keep the test lane's first six results. Reuse the four subject
            // slots for explicit production sources and matching operations.
            if (preserveSubjects && !requestsDocumentation && normalizedPath.EndsWith(".cs", StringComparison.Ordinal)) {
                string stem = fileStem.ToLowerInvariant();
                bool owner = compoundModules.Contains(topLevelModuleIdentity) || directTerms.Contains(topLevelModuleIdentity);
                if (explicitlyRequestsTest && !isTest && sourceNames.Contains(stem) && CamelBoundary.IsMatch(fileName)) {
                    subjectMatches[candidate.Path] = 20;
                } else if (owner && !isTest && roleIdentity.Length > 0 &&
                    !string.Equals(stem, "get" + topLevelModuleIdentity + "queryhandler", StringComparison.Ordinal) &&
                    HasNamedQuerySubject(fileWords, subjectTerms)) {
                    subjectMatches[candidate.Path] = 14;
                } else if (owner && explicitlyRequestsTest && string.Equals(stem, topLevelModuleIdentity + "controller", StringComparison.Ordinal)) {
                    subjectMatches[candidate.Path] = 11;
                } else if (owner && explicitlyRequestsTest && isTest && string.Equals(stem, topLevelModuleIdentity + "servicetests", StringComparison.Ordinal) &&
                    directTerms.Any(term => term.Length >= 4 && !stem.Contains(term, StringComparison.Ordinal) && normalizedTitle.Contains(term, StringComparison.Ordinal))) {
                    subjectMatches[candidate.Path] = 13;
                } else if (!isTest && !explicitlyRequestsTest && normalizedPath.Contains("/application/services/", StringComparison.Ordinal) &&
                    stem.Length >= 8 && HasNamedServiceAction(fileWords, subjectTerms, terms)) {
                    subjectMatches[candidate.Path] = 12;
                }
                if (workerIncident && owner && !isTest && stem.EndsWith("diagnostics", StringComparison.Ordinal) &&
                    directFileNameMatches.Length >= 2) { subjectMatches[candidate.Path] = 15; }
            }
            if (conversational && matchedRankingPolicy && explicitRoleMatches.Length > 0) {
                // Prose can reorder the subject and role, but must name all qualifiers.
                string[] roleWords = [.. fileWords.Where(word => !policy.StopTerms.Contains(word, StringComparer.Ordinal))];
                if (roleWords.Length >= 3 && roleWords.All(directTerms.Contains)) {
                    score += conversation!.RoleScore;
                    reasons.Add("fully named conversational role");
                }
            }
            int matchedFileWords = 0;
            foreach (string term in rankingTerms) {
                if (matchedFileWords < fileWords.Length && string.Equals(fileWords[matchedFileWords], term, StringComparison.Ordinal)) {
                    matchedFileWords++;
                }
            }
            if (readIntent && !isTest && roleIdentity.Length > 0 && HasCompleteReadSubject(fileWords, subjectTerms)) {
                score += policy.DirectFileNameAffinity.ScorePerMatch;
                reasons.Add("complete query subject");
            } else if (!matchedRankingPolicy && fileWords.Length >= 2 && matchedFileWords == fileWords.Length) {
                score += policy.DirectFileNameAffinity.ScorePerMatch;
                reasons.Add("complete compound file identity");
            }
            foreach (HashSet<string> negativeRoleGroup in negativeRoleGroups) {
                string[] matchedNegativeRoles = [.. negativeRoleGroup.Where(term =>
                    searchableFileIdentity.Contains(term, StringComparison.Ordinal))];
                int requiredMatches = Math.Min(2, negativeRoleGroup.Count);
                if (matchedNegativeRoles.Length < requiredMatches) {
                    continue;
                }
                int penalty = Math.Min(
                    matchedNegativeRoles.Length * policy.NegatedRolePenalty.ScorePerMatch,
                    policy.NegatedRolePenalty.MaximumScorePerPhrase);
                score -= penalty;
                reasons.Add($"negated role penalty {string.Join(", ", matchedNegativeRoles)}");
            }
            if (isExplicitTestCandidate &&
                !string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) &&
                !stronglyRequestsTest) {
                score -= policy.NonTestPenalty;
                reasons.Add("test candidate ranked after production");
            }
            bool isFrontendPath = normalizedPath.StartsWith(
                "fooddiary.web.client/",
                StringComparison.Ordinal);
            bool isCode = string.Equals(candidate.RecordType, "code", StringComparison.Ordinal);
            bool isImplementation = isCode || (string.Equals(candidate.RecordType, "query-document", StringComparison.Ordinal) &&
                Path.GetExtension(normalizedPath) is ".cs" or ".ts" or ".js" or ".mjs" or ".cjs");
            if (isImplementation &&
                string.Equals(changeType, "Frontend", StringComparison.OrdinalIgnoreCase) &&
                !isFrontendPath) {
                score -= policy.CrossLayerPenalty;
                reasons.Add("backend candidate penalty for frontend intent");
            } else if (isFrontendPath &&
                (string.Equals(changeType, "Api", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(changeType, "Backend", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(changeType, "Database", StringComparison.OrdinalIgnoreCase))) {
                score -= policy.CrossLayerPenalty;
                reasons.Add("frontend candidate penalty for backend intent");
            }
            bool isDocumentationCandidate =
                string.Equals(candidate.RecordType, "agent-guide", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(candidate.RecordType, "documentation", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(candidate.RecordType, "wiki-page", StringComparison.OrdinalIgnoreCase) ||
                normalizedPath.EndsWith("/agents.md", StringComparison.Ordinal) ||
                string.Equals(normalizedPath, "agents.md", StringComparison.Ordinal) ||
                (normalizedPath.StartsWith("docs/", StringComparison.Ordinal) &&
                    normalizedPath.EndsWith(".md", StringComparison.Ordinal));
            if (isDocumentationCandidate && penalizeImplementationDocumentation) {
                score -= policy.DocumentationImplementationPenalty.Score;
                reasons.Add("documentation candidate penalty for implementation intent");
            }
            bool moduleEntryPoint = IsModuleEntryPointQuery(normalizedPath, changeType, directQueryTerms, terms, policy);
            bool requestsAbstraction = moduleEntryPoint || queryTerms.Any(term => term is "interface" or "contract" or "abstraction");
            if (moduleEntryPoint) {
                reasons.Add("module entry-point abstraction penalty waived");
            }
            if (!requestsAbstraction && selectorPaths.Any(selectorPath => selectorPath.StartsWith(
                "fooddiary.application.abstractions/",
                StringComparison.Ordinal))) {
                score -= policy.ApplicationAbstractionPenalty;
            }
            if (!requestsAbstraction && InterfacePath.IsMatch(candidate.Path)) {
                score -= policy.InterfacePathPenalty;
            }
            if (!string.Equals(changeType, "Tests", StringComparison.OrdinalIgnoreCase) &&
                CompanionPath.IsMatch(candidate.Path) &&
                directFileNameMatches.Length < policy.DirectFileNameAffinity.CompanionPenaltyExemptionMatches) {
                score -= policy.CompanionFilePenalty;
                reasons.Add("companion file ranked after primary declaration");
            }
            if (isCode) {
                score += 20;
            }
            if (string.Equals(candidate.RecordType, "agent-guide", StringComparison.Ordinal)) {
                score += requestsGuidance ? policy.AgentGuideBoost : -policy.AgentGuideBoost;
                reasons.Add(requestsGuidance
                    ? "agent guide affinity"
                    : "agent guide penalty for code intent");
                if (candidate.BodySubjectMatch) {
                    score += policy.GuidanceSubjectBoost;
                    reasons.Add("requested guidance with literal subject");
                }
            }
            if (namedSources?.TryGetValue(candidate, out (int Score, string Reason) named) == true) {
                score = named.Score;
                reasons.Add(named.Reason);
            }
            if (string.Equals(candidate.RecordType, "code", StringComparison.Ordinal) &&
                requestsDeclaredSymbolIdentity &&
                candidate.Title.Split('\n')[0].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                    .Contains(trimmedQuery, StringComparer.OrdinalIgnoreCase)) {
                score = 900_000;
                reasons.Add("exact declared symbol identity");
            }
            if (declaringType is not null && string.Equals(candidate.RecordType, "code", StringComparison.Ordinal) &&
                ExactFileIdentity(candidate.Path, declaringType)) {
                bool declared = candidate.Title.Split('\n')[0].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                    .Contains(memberLookup.Groups["member"].Value, StringComparer.Ordinal);
                score = declared ? 850_000 : 800_000;
                reasons.Add(declared ? "file and declared member" : "file in member lookup");
            }
            if (ExactFileIdentity(candidate.Path, query)) {
                score = 1_000_000;
                reasons.Add("exact file identity");
            }
            ranked.Add(new RankedCandidate(candidate, score, reasons));
        }

        HashSet<string> seenPaths = [with(StringComparer.OrdinalIgnoreCase)];
        List<WikiContextSearchCandidate> result = [];
        foreach (RankedCandidate candidate in ranked
            .OrderByDescending(item => item.Score)
            .ThenBy(item => item.Raw.LexicalRank)
            .ThenBy(item => item.Raw.Path, StringComparer.Ordinal)) {
            if (!seenPaths.Add(candidate.Raw.Path)) {
                continue;
            }
            result.Add(new WikiContextSearchCandidate(
                result.Count + 1,
                candidate.Raw.Path,
                candidate.Raw.RecordType,
                candidate.Raw.Category,
                candidate.Score,
                Math.Round(candidate.Raw.LexicalRank, 6, MidpointRounding.AwayFromZero),
                candidate.Reasons) { SearchKey = candidate.Raw.RecordKey });
        }
        bool unmatchedIdentifier = ExplicitIdentifier.Matches(query).Select(match => match.Value)
            .Any(value => (value.Any(char.IsDigit) || CamelBoundary.IsMatch(value)) && !candidates.Any(candidate => candidate.Path.Contains(value, StringComparison.OrdinalIgnoreCase) ||
                candidate.Title.Contains(value, StringComparison.OrdinalIgnoreCase)));
        var fileNameCounts = result
            .GroupBy(candidate => Path.GetFileName(candidate.Path), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(group => group.Key, group => group.Count(), StringComparer.OrdinalIgnoreCase);
        // The margin between two requested files measures their order, not uncertainty
        // about which one was meant. Account for duplicates before applying the result limit.
        bool completeSourceList = sourceFiles.Length > 0 &&
            sourceFiles.All(name => fileNameCounts.GetValueOrDefault(name) == 1);
        bool IsListedSource(WikiContextSearchCandidate item) =>
            item.RecordType is "code" && item.Reasons.Contains(ExplicitSourceReason, StringComparer.Ordinal);
        bool requestsMultipleLayers = policy.ConfidenceCalibration.MultiLayerQueryPattern is { Length: > 0 } pattern &&
            Regex.IsMatch(query, pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
                TimeSpan.FromMilliseconds(100));
        int exactCount = result.Count(item => ExactFileIdentity(item.Path, query));
        List<WikiContextSearchCandidate> decorated = [.. result.Select((candidate, index) => {
            int? scoreMargin = index + 1 < result.Count
                ? candidate.Score - result[index + 1].Score
                : null;
            string sameNameKey = Path.GetFileName(candidate.Path).ToLowerInvariant();
            int sameNameCandidateCount = fileNameCounts[sameNameKey];
            bool recordTypeMismatch = policy.ConfidenceCalibration.ImplementationChangeTypes.Any(candidateChangeType =>
                    string.Equals(candidateChangeType, changeType, StringComparison.OrdinalIgnoreCase)) &&
                policy.ConfidenceCalibration.DocumentationRecordTypes.Any(recordType =>
                    string.Equals(recordType, candidate.RecordType, StringComparison.OrdinalIgnoreCase));
            bool exact = ExactFileIdentity(candidate.Path, query);
            bool multiLayerRequest = requestsMultipleLayers && !exact;
            bool requestedPair = completeSourceList && scoreMargin is not null &&
                IsListedSource(candidate) && IsListedSource(result[index + 1]);
            bool closeAlternatives = !requestedPair && scoreMargin <= policy.ConfidenceCalibration.AmbiguityMaximumMargin;
            bool ambiguous = multiLayerRequest || unmatchedIdentifier || (exact && exactCount > 1) ||
                (!exact && (recordTypeMismatch || closeAlternatives));
            string? ambiguityReason = null;
            if (multiLayerRequest) {
                ambiguityReason = "multi-layer-request";
            } else if (unmatchedIdentifier) {
                ambiguityReason = "unmatched-query-identifier";
            } else if (exact && exactCount > 1) {
                ambiguityReason = "multiple-exact-identities";
            } else if (!exact && recordTypeMismatch) {
                ambiguityReason = "record-type-change-type-mismatch";
            } else if (ambiguous) {
                ambiguityReason = "top-score-margin";
            }
            string confidence;
            if (ambiguous) {
                confidence = "low";
            } else if (exact) {
                confidence = "high";
            } else if (scoreMargin is null) {
                confidence = "unknown";
            } else if (scoreMargin >= policy.ConfidenceCalibration.HighMinimumMargin) {
                confidence = "high";
            } else {
                confidence = requestedPair || scoreMargin >= policy.ConfidenceCalibration.MediumMinimumMargin ? "medium" : "low";
            }
            return candidate with {
                Reasons = requestedPair && !ambiguous ? [.. candidate.Reasons, "distinct requested source files"] : candidate.Reasons,
                ScoreMargin = scoreMargin,
                Confidence = confidence,
                Ambiguous = ambiguous,
                AmbiguityReason = ambiguityReason,
                SameNameCandidateCount = sameNameCandidateCount,
            };
        })];
        List<WikiContextSearchCandidate> selected = PreserveScopeCoverage(
            decorated,
            normalizedScopes,
            limit);
        // The navigation packet reads ten paths. Keep the first six and use up
        // to four slots for explicit file subjects buried by generic role boosts.
        if (selected.Count >= 10 && decorated.Count > 10 && subjectMatches.Count != 0) {
            WikiContextSearchCandidate[] subjects = [.. decorated.Where(item => subjectMatches.ContainsKey(item.Path))
                .OrderByDescending(item => subjectMatches[item.Path]).Take(4)];
            foreach (WikiContextSearchCandidate item in subjects.Reverse()) {
                if (selected.Take(10).Contains(item)) { continue; }
                int slot = 9;
                while (slot >= 6 && (ExactFileIdentity(selected[slot].Path, query) ||
                    IsListedSource(selected[slot]) ||
                    subjects.Any(subject => string.Equals(subject.Path, selected[slot].Path, StringComparison.Ordinal)))) { slot--; }
                if (slot < 6) { break; }
                selected.Remove(item);
                selected.Insert(10, selected[slot]);
                selected[slot] = item with { Reasons = [.. item.Reasons, "direct subject coverage"] };
                if (selected.Count > limit) { selected.RemoveAt(limit); }
            }
        }
        return [.. selected.Select((candidate, index) => candidate with { Rank = index + 1 })];
    }

    // Mirror relatedComponentStyle in code-graph-path-layout.mjs. An optional
    // view qualifier cannot replace either of the two shared subject words.
    private static bool IsRelatedComponentStyle(
        string path, string[] words, bool view, HashSet<string> subjects, HashSet<string> namedComponents) {
        if (words.Length < 3 || !subjects.Contains(words[0])) { return false; }
        string? parent = Path.GetDirectoryName(path);
        if (namedComponents.Count > 0 && !namedComponents.Any(source =>
            string.Equals(Path.GetDirectoryName(source), parent, StringComparison.Ordinal))) { return false; }
        string[] directory = (Path.GetFileName(parent) ?? string.Empty).Split('-', '.');
        if (!string.Equals(directory[0], words[0], StringComparison.Ordinal)) { return false; }
        if (!view && words.SequenceEqual(directory, StringComparer.Ordinal)) { return false; }
        string[] subject = words[..^1];
        return subject.Count(word => !subjects.Contains(word)) <= (view ? 1 : 0) &&
            directory.Take(directory.Length - 1).Count(word => !subjects.Contains(word)) <= 1 &&
            directory.Intersect(subject, StringComparer.Ordinal).Count(subjects.Contains) >= 2;
    }

    // Keep this rule aligned with completeReadSubject in code-graph-path-layout.mjs.
    // Mirror namedQuerySubject and namedServiceAction in code-graph-path-layout.mjs.
    private static bool HasNamedQuerySubject(string[] words, HashSet<string> subjects) {
        if (words is not [.., "query", "handler"]) { return false; }
        bool matched = false;
        for (int index = 0; index < words.Length - 2; index++) {
            string word = words[index];
            if (word is "get" or "by" or "search") { continue; }
            if (!subjects.Contains(word) && !(word.EndsWith("ses", StringComparison.Ordinal) && subjects.Contains(word[..^2] + "is"))) {
                return false;
            }
            matched = true;
        }
        return matched;
    }

    private static bool HasNamedServiceAction(string[] words, HashSet<string> subjects, HashSet<string> terms) {
        if (words.Length < 2 || !words[^1].EndsWith("er", StringComparison.Ordinal)) { return false; }
        string action = words[^1][..^2];
        return (subjects.Contains(action) || terms.Contains(action)) &&
            words.Take(words.Length - 1).All(word => subjects.Contains(word) || terms.Contains(word));
    }

    private static bool HasCompleteReadSubject(string[] words, HashSet<string> subjects) {
        if (words is not ["get", .., "query", "handler"]) { return false; }
        int end = words.Length - 2;
        bool lookup = subjects.Contains("id") || subjects.Contains("detail");
        if (words is [.., "by", "id", "query", "handler"]) {
            if (!lookup) { return false; }
            end -= 2;
        }
        // Require a compound subject and an explicit match for every qualifier.
        if (end < 3) { return false; }
        for (int index = 1; index < end; index++) {
            string word = words[index];
            if (subjects.Contains(word)) { continue; }
            if (lookup || word is not [.., 's'] || !GetEnglishMorphologicalVariants(word).Any(subjects.Contains)) {
                return false;
            }
        }
        return true;
    }

    // For short lists of identifiers, literal sources take precedence over
    // inferred roles. Keep their margins small and below single-symbol scores.
    private static Dictionary<RawCandidate, (int Score, string Reason)>? NamedSources(
        string query, IReadOnlyList<RawCandidate> candidates) {
        string[] words = query.Split([' ', ',', '\t', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries);
        if (words.Length is < 2 or > 8 || words[0][0] is not (>= 'A' and <= 'Z') || !CamelBoundary.IsMatch(words[0])) {
            return null;
        }
        string[] names = [.. words.Where(word => word[0] is >= 'A' and <= 'Z' &&
            word.All(char.IsAsciiLetterOrDigit) && CamelBoundary.IsMatch(word)).Distinct(StringComparer.Ordinal)];
        if (names.Length < 2) { return null; }
        const int priority = 700_000;
        Dictionary<RawCandidate, (int Score, string Reason)> matches = [with(ReferenceEqualityComparer.Instance)];
        HashSet<int> representedNames = [];
        HashSet<string> portModules = [with(StringComparer.Ordinal)];
        List<(RawCandidate Raw, string Module)> members = [];
        bool namedPort = names.Length >= 3 && names[0] is ['I', >= 'A' and <= 'Z', ..];
        foreach (RawCandidate item in candidates) {
            string path = NormalizePath(item.Path);
            if (!path.EndsWith(".cs", StringComparison.Ordinal) || TestPath.IsMatch(path)) { continue; }
            string stem = Path.GetFileNameWithoutExtension(path);
            int nameIndex = Array.IndexOf(names, stem);
            // Prefer code over a catalog entry for the same path.
            int baseScore = item.RecordType is "code" ? priority : priority - 1;
            if (nameIndex >= 0) {
                representedNames.Add(nameIndex);
                matches[item] = (baseScore - (2 * nameIndex), ExplicitSourceReason);
            }
            string[] parts = path.Split('/', 4);
            if (parts is not ["Modules", _, _, _]) { continue; }
            if (namedPort && item.RecordType is "code") {
                string[] declarations = item.Title.Split('\n')[0].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (names.Skip(1).All(name => declarations.Contains(name, StringComparer.Ordinal))) {
                    if (nameIndex == 0) { portModules.Add(parts[1]); } else if (!InterfacePath.IsMatch(path)) { members.Add((item, parts[1])); }
                }
            }
            // For a module list, show each module's own read use case before
            // registrations and secondary matches from the leading module.
            int moduleIndex = Array.IndexOf(names, parts[1]);
            if (names.Length == words.Length && moduleIndex >= 0 && parts[2] is "Application" &&
                parts[3].StartsWith("Queries/", StringComparison.Ordinal) &&
                (string.Equals(stem, $"Get{parts[1]}QueryHandler", StringComparison.Ordinal) ||
                 (parts[1] is [.., 's'] && string.Equals(stem, $"Get{parts[1][..^1]}QueryHandler", StringComparison.Ordinal)))) {
                representedNames.Add(moduleIndex);
                matches[item] = (baseScore - (2 * moduleIndex), "named module query handler");
            }
        }
        // Conjunctive declaration evidence is specific to the named port's owner.
        foreach ((RawCandidate item, string module) in members) {
            if (portModules.Contains(module)) { matches[item] = (priority + 1, "declared members in named interface module"); }
        }
        return representedNames.Count >= 2 || portModules.Count > 0 ? matches : null;
    }

    private static bool ExactFileIdentity(string path, string query) {
        string identity = NormalizePath(query.Trim());
        string normalized = NormalizePath(path);
        string name = Path.GetFileName(normalized);
        return string.Equals(identity, normalized, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(identity, name, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(identity, Path.GetFileNameWithoutExtension(name), StringComparison.OrdinalIgnoreCase);
    }

    private static List<WikiContextSearchCandidate> PreserveScopeCoverage(
        IReadOnlyList<WikiContextSearchCandidate> ranked,
        IReadOnlyList<string> normalizedScopes,
        int limit) {
        List<WikiContextSearchCandidate> selected = [.. ranked.Take(limit)];
        if (selected.Count == 0 || normalizedScopes.Count == 0 || limit < normalizedScopes.Count) {
            return selected;
        }

        foreach (string scope in normalizedScopes) {
            if (selected.Any(candidate => IsWithinScope(candidate.Path, scope))) {
                continue;
            }

            WikiContextSearchCandidate? scopedCandidate = ranked.FirstOrDefault(candidate =>
                IsWithinScope(candidate.Path, scope));
            if (scopedCandidate is null || selected.Contains(scopedCandidate)) {
                continue;
            }

            int replacementIndex = -1;
            for (int index = selected.Count - 1; index >= 0; index--) {
                WikiContextSearchCandidate current = selected[index];
                bool isOnlyRepresentative = normalizedScopes.Any(candidateScope =>
                    IsWithinScope(current.Path, candidateScope) &&
                    selected.Count(candidate => IsWithinScope(candidate.Path, candidateScope)) == 1);
                if (!isOnlyRepresentative) {
                    replacementIndex = index;
                    break;
                }
            }
            if (replacementIndex >= 0) {
                selected[replacementIndex] = scopedCandidate;
                selected.Sort((left, right) => {
                    int scoreComparison = right.Score.CompareTo(left.Score);
                    return scoreComparison != 0
                        ? scoreComparison
                        : StringComparer.Ordinal.Compare(left.Path, right.Path);
                });
            }
        }
        return selected;
    }

    private static bool IsWithinScope(string path, string normalizedScope) {
        string normalizedPath = NormalizePath(path).ToLowerInvariant();
        return normalizedPath.Equals(normalizedScope, StringComparison.Ordinal) ||
            normalizedPath.StartsWith($"{normalizedScope}/", StringComparison.Ordinal) ||
            normalizedScope.StartsWith($"{normalizedPath}/", StringComparison.Ordinal);
    }

    private sealed record SearchTerms(string[] Query, string[] Direct, string[] Ranking, IReadOnlyList<HashSet<string>> NegativeRoles);

    private static SearchTerms PrepareTerms(string query, RankingPolicy policy) {
        IReadOnlyList<HashSet<string>> groups = GetNegatedRoleTermGroups(query, policy);
        HashSet<string> negative = [with(groups.SelectMany(group => group), StringComparer.Ordinal)];
        string[] alternatives = GetNegatedRoleAlternatives(groups, policy);
        string[] directTerms = GetDirectQueryTerms(query, policy);
        string[] Expand(bool morphology) {
            List<string> terms = [.. directTerms];
            HashSet<string> seen = [with(terms, StringComparer.Ordinal)];
            if (morphology) {
                foreach (string term in directTerms) { AddExpansions(GetEnglishMorphologicalVariants(term), terms, seen); }
            }
            AddConfiguredExpansions(directTerms, policy, terms, seen);
            return [.. terms.Take(policy.MaximumQueryTerms)
                .Where(term => !negative.Contains(term)).Concat(alternatives)
                .Distinct(StringComparer.Ordinal).Take(policy.MaximumQueryTerms)];
        }
        string[] expanded = Expand(morphology: true);
        bool question = query.Contains('?', StringComparison.Ordinal) || Regex.IsMatch(query,
            @"^(?:where|find|locate|which|где|как|какие|найди|нужно|хочу)\b", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        return new SearchTerms(expanded, [.. directTerms.Where(term => !negative.Contains(term))],
            question ? expanded : Expand(morphology: false), groups);
    }

    private static string[] GetDirectQueryTerms(string query, RankingPolicy policy) {
        List<string> terms = [];
        HashSet<string> seen = [with(StringComparer.Ordinal)];
        HashSet<string> stopTerms = [with(policy.StopTerms, StringComparer.Ordinal)];
        foreach (Match match in Terms.Matches(ExpandSearchText(query).ToLowerInvariant())) {
            if (match.Value.Length >= 2 && !stopTerms.Contains(match.Value) && seen.Add(match.Value)) {
                terms.Add(match.Value);
            }
        }
        foreach (Match match in HyphenatedIdentifier.Matches(query.ToLowerInvariant())) {
            string compact = match.Value.Replace("-", string.Empty, StringComparison.Ordinal);
            if (!stopTerms.Contains(compact) && seen.Add(compact)) {
                terms.Add(compact);
            }
        }
        return [.. terms];
    }

    private static void AddConfiguredExpansions(
        IReadOnlyList<string> directTerms,
        RankingPolicy policy,
        List<string> terms,
        HashSet<string> seen) {
        foreach (string term in directTerms) {
            foreach ((string termGroup, string[] expansions) in policy.QueryTermExpansions) {
                if (termGroup.Split('|', StringSplitOptions.RemoveEmptyEntries).Contains(term, StringComparer.Ordinal)) {
                    AddExpansions(expansions.Contains("@inflect", StringComparer.Ordinal) ? [.. GetEnglishMorphologicalVariants(term).Take(1)] : expansions, terms, seen);
                }
            }
            foreach ((string prefix, string[] prefixExpansions) in policy.QueryPrefixExpansions) {
                if (prefix.Split('|', StringSplitOptions.RemoveEmptyEntries).Any(candidate =>
                    candidate is [.., '$'] ? string.Equals(term, candidate[..^1], StringComparison.Ordinal) : term.StartsWith(candidate, StringComparison.Ordinal))) {
                    AddExpansions(prefixExpansions, terms, seen);
                }
            }
        }
        foreach (QueryContextExpansion expansion in policy.QueryContextExpansions ?? []) {
            if (expansion.RequiredTerms.All(group => group.Split('|').Any(seen.Contains))) {
                AddExpansions(expansion.Terms, terms, seen);
            }
        }
    }

    private static string[] GetEnglishMorphologicalVariants(string term) {
        if (term.Any(character => character is < 'a' or > 'z')) {
            return [];
        }
        List<string> variants = [];
        // @inflect takes the first variant. Prefer the longer plural suffix
        // and keep the single-s alternative for identifier matching.
        if (term.Length > 4 && new[] { "xes", "ches", "shes", "sses", "zes" }
            .Any(suffix => term.EndsWith(suffix, StringComparison.Ordinal))) {
            variants.Add(term[..^2]);
        }
        if (term.Length > 4 && term.EndsWith("ies", StringComparison.Ordinal)) {
            variants.Add($"{term[..^3]}y");
        } else if (term.Length > 3 && term is [.., 's'] && !term.EndsWith("ss", StringComparison.Ordinal)) {
            variants.Add(term[..^1]);
        }
        if (term.Length > 5 && term.EndsWith("ing", StringComparison.Ordinal)) {
            string stem = term[..^3];
            variants.Add(stem);
            variants.Add($"{stem}e");
            if (stem.Length > 2 && stem[^1] == stem[^2]) {
                variants.Add(stem[..^1]);
            }
        }
        if (term.Length > 4 && term.EndsWith("ied", StringComparison.Ordinal)) { variants.Add($"{term[..^3]}y"); }
        if (term.Length > 4 && term.EndsWith("ed", StringComparison.Ordinal)) {
            variants.Add(term[..^2]);
            variants.Add(term[..^1]);
        }
        return [.. variants];
    }

    private static IReadOnlyList<HashSet<string>> GetNegatedRoleTermGroups(
        string query,
        RankingPolicy policy) {
        if (policy.NegatedRolePenalty.Markers.Length == 0 ||
            policy.NegatedRolePenalty.RoleTerms.Length == 0) {
            return [];
        }
        string markerPattern = string.Join(
            '|',
            policy.NegatedRolePenalty.Markers.Select(Regex.Escape));
        Regex expression = new(
            $@"(?:^|\s)(?:{markerPattern})\s+(?<phrase>.+?)(?=(?:\s+(?:и\s+)?(?:{markerPattern})\s+)|[,;:—–]|\s+(?:а|but)\s+|$)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture,
            TimeSpan.FromMilliseconds(100));
        HashSet<string> roleTerms = [with(
            policy.NegatedRolePenalty.RoleTerms.Select(term => term.ToLowerInvariant()),
            StringComparer.Ordinal)];
        List<HashSet<string>> groups = [];
        foreach (Match match in expression.Matches(ExpandSearchText(query).ToLowerInvariant())) {
            HashSet<string> group = [with(StringComparer.Ordinal)];
            foreach (string term in GetDirectQueryTerms(match.Groups["phrase"].Value, policy)) {
                if (roleTerms.Contains(term)) {
                    group.Add(term);
                    continue;
                }
                List<string> expansions = [];
                AddConfiguredExpansions(
                    [term],
                    policy,
                    expansions,
                    [with(StringComparer.Ordinal)]);
                group.UnionWith(expansions.Where(roleTerms.Contains));
            }
            if (group.Count > 0) {
                groups.Add(group);
            }
        }
        return groups;
    }

    private static string[] GetNegatedRoleAlternatives(
        IReadOnlyList<HashSet<string>> negativeRoleGroups,
        RankingPolicy policy) =>
        [.. negativeRoleGroups
            .SelectMany(group => group)
            .Where(policy.NegatedRoleAlternatives.ContainsKey)
            .SelectMany(term => policy.NegatedRoleAlternatives[term])
            .Distinct(StringComparer.Ordinal)];

    private static void AddExpansions(
        IReadOnlyList<string> expansions,
        List<string> terms,
        HashSet<string> seen) {
        foreach (string expansion in expansions) {
            if (seen.Add(expansion)) {
                terms.Add(expansion);
            }
        }
    }

    internal static string ExpandSearchText(string value) {
        // Paths and short titles are expanded for every candidate. Each camel-case
        // boundary consumes two distinct characters, so at most length / 2 spaces fit.
        if (value.Length <= 512) {
            Span<char> buffer = stackalloc char[value.Length + (value.Length / 2)];
            int length = 0;
            for (int index = 0; index < value.Length; index++) {
                char current = value[index];
                if (IsSeparator(current)) {
                    buffer[length++] = ' ';
                    while (index + 1 < value.Length && IsSeparator(value[index + 1])) { index++; }
                    continue;
                }
                if (index > 0 && char.IsUpper(current) && (char.IsLower(value[index - 1]) || char.IsNumber(value[index - 1]))) {
                    buffer[length++] = ' ';
                }
                buffer[length++] = current;
            }
            return buffer[..length].SequenceEqual(value) ? value : string.Concat(value, " ", buffer[..length]);
        }

        // Keep the existing timeouts for long inputs.
        string expanded = Separators.Replace(
            CamelBoundary.Replace(value, "${left} ${right}"),
            " ");
        return string.Equals(expanded, value, StringComparison.Ordinal)
            ? value
            : $"{value} {expanded}";

        static bool IsSeparator(char character) => character is '_' or '/' or '.' or '\\' or '-';
    }

    private RankingPolicy ReadPolicy() {
        // Editors and Git can replace a policy without changing its length or timestamp.
        // Cache only successful parses and pin one version for the duration of a batch.
        string text = File.ReadAllText(_policyPath);
        lock (_policyGate) {
            if (_policy is not null && string.Equals(_policyText, text, StringComparison.Ordinal)) { return _policy; }
            _policy = LoadPolicy(text);
            _recent.Clear();
            _policyText = text;
            return _policy;
        }
    }

    private static RankingPolicy LoadPolicy(string text) {
        RankingPolicy? policy = JsonSerializer.Deserialize<RankingPolicy>(text, JsonOptions);
        if (policy is null ||
            policy.SchemaVersion != 1 ||
            policy.MaximumQueryTerms < 1 ||
            policy.CandidatePoolLimit < 1 ||
            policy.IdentityCandidatePoolLimit < 1 ||
            policy.StopTerms is null ||
            policy.PathTermAffinity is null ||
            policy.DirectFileNameAffinity is null ||
            policy.DirectFileNameAffinity.CompanionPenaltyExemptionMatches < 1 ||
            policy.MatchedPolicyFileNameAffinity is null ||
            policy.ExplicitTestAffinity is null ||
            policy.NegatedRolePenalty is null ||
            policy.QueryTermExpansions is null ||
            policy.QueryPrefixExpansions is null ||
            policy.ModuleIdentityMinimumLength < 1 ||
            policy.ModuleIdentityLeadingTermCount < 1 ||
            policy.ModuleIdentityAffinityLeadingTermCount < 1 ||
            policy.AdminIntentTerms is null ||
            policy.UnrequestedAdminPenaltyExemptionMatches < 1 ||
            policy.DocumentationImplementationPenalty is null ||
            policy.DocumentationImplementationPenalty.ChangeTypes is null ||
            policy.DocumentationImplementationPenalty.RequestTerms is null ||
            policy.NegatedRoleAlternatives is null ||
            policy.PathBoosts is null ||
            policy.IdentityBoosts is null ||
            policy.GenericAffinities is null ||
            policy.GenericAffinities.InfrastructureIntentTerms is null ||
            policy.GenericAffinities.InfrastructureMinimumMatches < 1 ||
            policy.GenericAffinities.InfrastructureExcludedIntentTerms is null ||
            policy.GenericAffinities.InfrastructurePathFragments is null ||
            policy.IdentityBoosts?.Any(boost =>
                !string.IsNullOrWhiteSpace(boost.IdentityScope) &&
                !string.Equals(boost.IdentityScope, "path", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(boost.IdentityScope, "file", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(boost.IdentityScope, "identity", StringComparison.OrdinalIgnoreCase)) == true ||
            policy.StructuralRoleBoosts?.Any(boost =>
                !string.IsNullOrWhiteSpace(boost.IdentityScope) &&
                !string.Equals(boost.IdentityScope, "path", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(boost.IdentityScope, "file", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(boost.IdentityScope, "identity", StringComparison.OrdinalIgnoreCase)) == true) {
            throw new InvalidDataException("Context-search ranking policy is invalid.");
        }
        return policy;
    }

    private static WikiContextSearchResult Unavailable(
        string reason,
        Stopwatch stopwatch,
        IReadOnlyList<string>? queryTerms = null,
        int indexedDocuments = 0,
        string? fingerprint = null,
        string? updatedAtUtc = null,
        string? changeSetFingerprint = null,
        string? gitHead = null) =>
        new(
            Authority: "sqlite-derived",
            Reader: "in-process-microsoft-data-sqlite",
            Ready: false,
            IndexedDocuments: indexedDocuments,
            Fingerprint: fingerprint,
            UpdatedAtUtc: updatedAtUtc,
            ChangeSetFingerprint: changeSetFingerprint,
            GitHead: gitHead,
            Fresh: false,
            QueryTerms: queryTerms ?? [],
            Candidates: [],
            QueryDurationMilliseconds: ElapsedMilliseconds(stopwatch),
            UnavailableReason: reason);

    private static double ElapsedMilliseconds(Stopwatch stopwatch) =>
        Math.Round(stopwatch.Elapsed.TotalMilliseconds, 2, MidpointRounding.AwayFromZero);

    private static bool CompoundModuleMention(string module, IReadOnlyList<string> terms) {
        for (int start = 0; start < terms.Count; start++) {
            string phrase = terms[start];
            for (int end = start + 1; end < terms.Count && end < start + 4; end++) {
                phrase += terms[end];
                if (string.Equals(phrase, module, StringComparison.Ordinal) ||
                    (module is [.., 's'] && !module.EndsWith("ss", StringComparison.Ordinal) && !module.EndsWith("status", StringComparison.Ordinal) &&
                        string.Equals(phrase, module[..^1], StringComparison.Ordinal))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static string[] GetRankingPathIdentities(string path) {
        string[] rootParts = path.Split('/', 3);
        if (rootParts.Length == 3 && string.Equals(rootParts[0], "fooddiary.readmodel.composition", StringComparison.Ordinal) &&
            rootParts[1].Length > 0 && rootParts[2].EndsWith(".cs", StringComparison.Ordinal) && !TestPath.IsMatch(path)) {
            return [path, $"fooddiary.infrastructure/persistence/{rootParts[1]}/{rootParts[2]}"];
        }
        if (rootParts.Length == 3 && rootParts[0] is "shared" or "tooling" or "hosts" or "platform" && string.Equals(rootParts[1], "tests", StringComparison.Ordinal)) {
            string[] testPath = rootParts[2].Split('/', 2);
            if (testPath.Length == 2 && testPath[0].EndsWith(".tests", StringComparison.Ordinal) && testPath[1].Length > 0) {
                return [path, $"tests/{rootParts[2]}"];
            }
        }
        const string integrationsPrefix = "shared/fooddiary.integrations.http/";
        if (rootParts.Length == 3 && string.Equals(rootParts[0], "shared", StringComparison.Ordinal) && !TestPath.IsMatch(path)) {
            string[] projectParts = rootParts[1].Split('.');
            if (projectParts.Length == 3 && string.Equals(projectParts[0], "fooddiary", StringComparison.Ordinal) && projectParts[1].Length > 0 &&
                string.Equals(projectParts[2], "contracts", StringComparison.Ordinal) && rootParts[2].Length > 0) {
                return [path, $"fooddiary.application.abstractions/{rootParts[2]}"];
            }
            if (projectParts.Length == 3 && string.Equals(projectParts[0], "fooddiary", StringComparison.Ordinal) && projectParts[1].Length > 0 &&
                string.Equals(projectParts[2], "infrastructure", StringComparison.Ordinal) && rootParts[2].StartsWith("persistence/", StringComparison.Ordinal)) {
                return [path, $"fooddiary.infrastructure/persistence/{projectParts[1]}/{rootParts[2]["persistence/".Length..]}"];
            }
            if (string.Equals(rootParts[1], "fooddiary.email.mailrelay", StringComparison.Ordinal)) {
                return [path, $"fooddiary.integrations/email/{rootParts[2]}"];
            }
            if (projectParts.Length == 3 && string.Equals(projectParts[0], "fooddiary", StringComparison.Ordinal) && projectParts[1].Length > 0 &&
                string.Equals(projectParts[2], "persistencemodel", StringComparison.Ordinal) && rootParts[2].Length > 0) {
                string modelTail = rootParts[2];
                return [path, modelTail.StartsWith("configurations/", StringComparison.Ordinal)
                    ? $"fooddiary.infrastructure/persistence/configurations/{projectParts[1]}/{modelTail["configurations/".Length..]}"
                    : $"fooddiary.infrastructure/persistence/{projectParts[1]}/{modelTail}"];
            }
        }
        if (path.StartsWith(integrationsPrefix, StringComparison.Ordinal) && !TestPath.IsMatch(path)) {
            return [path, $"fooddiary.integrations/{path[integrationsPrefix.Length..]}"];
        }
        const string primitivesPrefix = "shared/fooddiary.domain.primitives/";
        if (path.StartsWith(primitivesPrefix, StringComparison.Ordinal) && !TestPath.IsMatch(path)) {
            return [path, $"fooddiary.domain/{path[primitivesPrefix.Length..]}"];
        }
        string[] parts = path.Split('/', 4);
        if (parts.Length == 4 && string.Equals(parts[0], "modules", StringComparison.Ordinal) &&
            string.Equals(parts[2], "tests", StringComparison.Ordinal)) {
            string[] testParts = parts[3].Split('/', 2);
            string prefix = $"fooddiary.modules.{parts[1]}.";
            if (testParts.Length == 2 && testParts[1].Length > 0 && testParts[0].StartsWith(prefix, StringComparison.Ordinal)) {
                string testProject = testParts[0][prefix.Length..];
                if (testProject is "application.tests" or "domain.tests" or "infrastructure.tests" or
                    "infrastructure.integration.tests" or "infrastructure.integrationtests") {
                    return testProject is "infrastructure.integration.tests" or "infrastructure.integrationtests"
                        ? [path, $"tests/fooddiary.{testProject}/{testParts[1]}",
                            $"platform/tests/fooddiary.infrastructure.integrationtests/{testParts[1]}"]
                        : [path, $"tests/fooddiary.{testProject}/{testParts[1]}"];
                }
            }
        }
        if (parts.Length != 4 || !string.Equals(parts[0], "modules", StringComparison.Ordinal) || parts[3].Length == 0 || TestPath.IsMatch(path)) {
            return [path];
        }
        string tail = parts[3];
        string? alias = parts[2] switch {
            "persistencemodel" => $"fooddiary.infrastructure/persistence/{tail}",
            "application.abstractions" => $"fooddiary.application.abstractions/{tail}",
            "domain.contracts" when tail.StartsWith("enums/", StringComparison.Ordinal) || tail.StartsWith("valueobjects/", StringComparison.Ordinal) =>
                $"fooddiary.domain/{tail}",
            "presentation" => $"fooddiary.presentation.api/{tail}",
            // Consumer contracts keep abstraction selectors; they gain no implementation layer.
            "contracts" => $"fooddiary.application.abstractions/{tail}",
            "application" => tail.StartsWith("abstractions/", StringComparison.Ordinal)
                ? $"fooddiary.application.abstractions/{tail["abstractions/".Length..]}"
                : $"fooddiary.application.{parts[1]}/{tail}",
            "domain" => $"fooddiary.domain/{tail}",
            "infrastructure" when tail.StartsWith("providers/", StringComparison.Ordinal) =>
                $"fooddiary.integrations/{tail["providers/".Length..]}",
            "infrastructure" => tail.StartsWith("model/", StringComparison.Ordinal)
                ? $"fooddiary.infrastructure/persistence/{tail["model/".Length..]}"
                : $"fooddiary.infrastructure/{tail}",
            _ => null,
        };
        return alias is null ? [path] : [path, alias];
    }

    private static string GetRankingModuleIdentity(string path) {
        string[] parts = path.Split('/');
        string root = (parts.Length >= 4 && string.Equals(parts[0], "modules", StringComparison.Ordinal)) ||
            (parts.Length >= 3 && string.Equals(parts[0], "fooddiary.readmodel.composition", StringComparison.Ordinal)) ? parts[1] : parts[0];
        if (root.StartsWith("fooddiary.application.", StringComparison.Ordinal)) {
            root = root["fooddiary.application.".Length..];
        }
        if (root.StartsWith("fooddiary.", StringComparison.Ordinal)) {
            root = root["fooddiary.".Length..];
        }
        return new string([.. root.Where(char.IsLetterOrDigit)]);
    }

    // Keep this penalty waiver and the integer frequency buckets in parity with
    // code-graph-path-layout.mjs. Neither changes candidate recall or module identity.
    private static bool IsModuleEntryPointQuery(
        string path,
        string changeType,
        IReadOnlyList<string> directTerms,
        HashSet<string> terms,
        RankingPolicy policy) {
        string[] parts = path.Split('/', 4);
        if (changeType.ToLowerInvariant() is not ("backend" or "any") ||
            parts.Length != 4 || !string.Equals(parts[0], "modules", StringComparison.Ordinal) ||
            !string.Equals(parts[2], "application", StringComparison.Ordinal) || TestPath.IsMatch(path)) {
            return false;
        }
        string module = GetRankingModuleIdentity(path);
        if (module.Length < policy.ModuleIdentityMinimumLength ||
            !directTerms.Take(policy.ModuleIdentityLeadingTermCount)
                .Select(term => new string([.. term.Where(char.IsLetterOrDigit)]))
                .Contains(module, StringComparer.Ordinal)) {
            return false;
        }
        GenericAffinities affinity = policy.GenericAffinities;
        return !affinity.DomainIntentTerms.Concat(affinity.ApiIntentTerms)
            .Concat(affinity.DatabaseIntentTerms).Concat(affinity.IntegrationIntentTerms)
            .Concat(affinity.InfrastructureIntentTerms)
            .Concat(["implementation", "options", "configuration", "test"])
            .Any(term => terms.Contains(term.ToLowerInvariant()));
    }

    private static Dictionary<string, int> GetTestIdentityWeights(
        IReadOnlyList<string> directTerms,
        IReadOnlyList<RawCandidate> candidates,
        DirectFileNameAffinity affinity) {
        string[] identities = [.. candidates.Select(candidate => NormalizePath(candidate.Path).ToLowerInvariant())
            .Distinct(StringComparer.Ordinal)
            .Select(path => ExpandSearchText(Path.GetFileName(path)).ToLowerInvariant())];
        Dictionary<string, int> weights = [with(StringComparer.Ordinal)];
        foreach (string term in directTerms.Distinct(StringComparer.Ordinal)) {
            if (term is "test" or "tests" or "spec" or "specs" or "feature" or "features") {
                continue;
            }
            if (!(term.Length >= affinity.MinimumTermLength ||
                (term.Length >= 2 && term.All(char.IsLetterOrDigit) && term.Any(char.IsLetter) && term.Any(char.IsDigit)))) {
                continue;
            }
            int frequency = identities.Count(identity => identity.Contains(term, StringComparison.Ordinal));
            int buckets = frequency == 0 ? 0 : (int)Math.Floor(Math.Log2((identities.Length + 1d) / (frequency + 1d)));
            weights[term] = Math.Min(buckets * affinity.ScorePerMatch, affinity.MaximumScore);
        }
        return weights;
    }

    private static string NormalizePath(string path) => path.Replace('\\', '/');

    private sealed record RawCandidate(
        string RecordType,
        string RecordKey,
        string Path,
        string SourcePath,
        string Category,
        string Title,
        double LexicalRank,
        bool BodySubjectMatch = false);

    private sealed record RankedCandidate(
        RawCandidate Raw,
        int Score,
        IReadOnlyList<string> Reasons);

    private sealed record RankingPolicy(
        int SchemaVersion,
        int MaximumQueryTerms,
        int CandidatePoolLimit,
        int IdentityCandidatePoolLimit,
        string[] StopTerms,
        PathTermAffinity PathTermAffinity,
        DirectFileNameAffinity DirectFileNameAffinity,
        PathTermAffinity MatchedPolicyFileNameAffinity,
        ScoreCap ExplicitTestAffinity,
        NegatedRolePenalty NegatedRolePenalty,
        int NonTestPenalty,
        int ApplicationAbstractionPenalty,
        int InterfacePathPenalty,
        int AgentGuideBoost,
        int CompanionFilePenalty,
        int CrossLayerPenalty,
        int ModuleIdentityMinimumLength,
        int ModuleIdentityLeadingTermCount,
        int ModuleIdentityAffinityLeadingTermCount,
        int ModuleIdentityScore,
        string[] AdminIntentTerms,
        int UnrequestedAdminPenalty,
        int UnrequestedAdminPenaltyExemptionMatches,
        DocumentationImplementationPenalty DocumentationImplementationPenalty,
        ConfidenceCalibration ConfidenceCalibration,
        Dictionary<string, string[]> QueryTermExpansions,
        Dictionary<string, string[]> QueryPrefixExpansions,
        Dictionary<string, string[]> NegatedRoleAlternatives,
        PathBoost[] PathBoosts,
        IdentityBoost[] IdentityBoosts,
        GenericAffinities GenericAffinities,
        StructuralRoleBoost[]? StructuralRoleBoosts = null,
        ConversationalAffinity? ConversationalAffinity = null,
        QueryContextExpansion[]? QueryContextExpansions = null,
        int GuidanceSubjectBoost = 0);

    private sealed record QueryContextExpansion(string[] RequiredTerms, string[] Terms);

    private sealed record ConversationalAffinity(int MinimumWords, int ScorePerSubject, int MaximumSubjectScore, int FrequencyPenalty, int LayerScore, int RoleScore, string[] ExcludedTerms);

    private sealed record ConfidenceCalibration(
        int AmbiguityMaximumMargin,
        int HighMinimumMargin,
        int MediumMinimumMargin,
        string[] ImplementationChangeTypes,
        string[] DocumentationRecordTypes,
        string? MultiLayerQueryPattern = null);

    private sealed record GenericAffinities(
        int RoleScorePerMatch,
        int MaximumRoleScore,
        string[] RoleTerms,
        string[] DomainIntentTerms,
        string[] DomainPathPrefixes,
        int DomainScore,
        string[] ApiIntentTerms,
        string[] ApiPathFragments,
        int ApiScore,
        string[] DatabaseIntentTerms,
        string[] DatabasePathFragments,
        int DatabaseScore,
        string[] AdminIntentTerms,
        string[] AdminPathFragments,
        int AdminScore,
        string[] IntegrationIntentTerms,
        string[] IntegrationPathPrefixes,
        int IntegrationScore,
        string[] InfrastructureIntentTerms,
        int InfrastructureMinimumMatches,
        string[] InfrastructureExcludedIntentTerms,
        string[] InfrastructurePathFragments,
        int InfrastructureScore,
        string[] NodeIntentTerms,
        string[] NodePathSuffixes,
        int NodeScore,
        string[] PowershellIntentTerms,
        string[] PowershellPathSuffixes,
        int PowershellScore,
        string[] WikiToolIntentTerms,
        string[] WikiToolPathPrefixes,
        int WikiToolScore,
        Dictionary<string, int>? RoleScoreOverrides = null);

    private sealed record PathTermAffinity(
        int MinimumTermLength,
        int ScorePerMatch,
        int MaximumScore);

    private sealed record DirectFileNameAffinity(
        int MinimumTermLength,
        int ScorePerMatch,
        int MaximumScore,
        int CompanionPenaltyExemptionMatches);

    private sealed record DocumentationImplementationPenalty(
        int Score,
        string[] ChangeTypes,
        string[] RequestTerms);

    private sealed record ScoreCap(
        int ScorePerMatch,
        int MaximumScore,
        int NonTestPenalty = 0);

    private sealed record NegatedRolePenalty(
        string[] Markers,
        string[] RoleTerms,
        int ScorePerMatch,
        int MaximumScorePerPhrase);

    private sealed record PathBoost(
        string Id,
        string[] QueryTerms,
        int MinimumMatches,
        string[] PathPrefixes,
        int Score,
        bool DirectOnly = false,
        string[]? ExcludedQueryTerms = null);

    private sealed record IdentityBoost(
        string Id,
        string[] QueryTerms,
        int MinimumMatches,
        string[] IdentityTerms,
        int MinimumIdentityMatches,
        int Score,
        bool DirectOnly = false,
        string? IdentityScope = null,
        string[]? ChangeTypes = null,
        string[]? ExcludedQueryTerms = null);

    private sealed record StructuralRoleBoost(
        string Id,
        string[]? QueryTerms = null,
        int MinimumMatches = 0,
        string[]? CandidateTerms = null,
        int MinimumCandidateMatches = 0,
        int MinimumQueryIdentityMatches = 0,
        int Score = 0,
        int ScorePerQueryIdentityMatch = 0,
        int? MaximumQueryIdentityScore = null,
        int? MinimumAffinityTermLength = null,
        bool DirectOnly = false,
        string? IdentityScope = null,
        string[]? ChangeTypes = null,
        string[]? RecordTypes = null,
        string[]? PathPrefixes = null,
        string[]? ExcludedPathPrefixes = null,
        string[]? PathSuffixes = null,
        string[]? ExcludedQueryTerms = null,
        bool AffinityDirectOnly = true,
        bool ExcludeTests = false);
}
