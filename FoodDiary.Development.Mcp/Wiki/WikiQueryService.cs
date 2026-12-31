using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using FoodDiary.Development.Mcp.ChangeSets;
using FoodDiary.Development.Mcp.Diagnostics;
using FoodDiary.Development.Mcp.Protocol;

namespace FoodDiary.Development.Mcp.Wiki;

public sealed class WikiQueryService(
    IWikiCommandExecutor executor,
    IChangeSetSnapshotService snapshots,
    WikiQueryCache? queryCache = null,
    IWikiContextSearch? contextSearch = null,
    WikiRuntimeTelemetry? telemetry = null,
    string? repositoryRoot = null) {
    private readonly WikiQueryCache _queryCache = queryCache ??
        new WikiQueryCache(TimeProvider.System, new WikiRuntimeTelemetry());
    private readonly WikiRuntimeTelemetry _telemetry = telemetry ?? new WikiRuntimeTelemetry();
    // A bounded set of gates coalesces identical cache misses without retaining
    // user queries or coupling a waiter's cancellation to the running command.
    private readonly SemaphoreSlim[] _queryGates =
        [.. Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1))];
    private readonly SemaphoreSlim _refreshGate = new(1, 1);
    private long _refreshGeneration;
    // Only accessed under _refreshGate. Never retain another caller's result.
    private string? _publishedFingerprint;

    public Task<WikiCommandResult> GetTestPlanAsync(
        string? intent,
        IReadOnlyList<string>? plannedPaths,
        IReadOnlyList<string>? changedPaths,
        IReadOnlyList<string>? executedChecks,
        CancellationToken cancellationToken) =>
        GetTestPlanAsync(
            intent,
            plannedPaths,
            changedPaths,
            executedChecks,
            baseRevision: null,
            headRevision: null,
            cancellationToken);

    public Task<DevelopmentContext> GetDevelopmentContextAsync(
        string intent,
        string query,
        string? plannedPath,
        CancellationToken cancellationToken) =>
        GetDevelopmentContextAsync(
            intent,
            query,
            plannedPath,
            baseRevision: null,
            headRevision: null,
            cancellationToken);

    public async Task<WikiCommandResult> GetChangeContextAsync(
        string intent,
        string? plannedPath,
        bool compact,
        CancellationToken cancellationToken) {
        ArgumentException.ThrowIfNullOrWhiteSpace(intent);

        List<string> arguments = ["-Format", "Json", "-Objective", intent];
        if (compact) {
            arguments.Add("-Compact");
        }
        string[] relevantPaths = NormalizePaths([plannedPath], repositoryRoot);
        AddPaths(arguments, "-ProposedPath", relevantPaths);
        ChangeSetSnapshot snapshot = await snapshots.GetAsync(relevantPaths, cancellationToken);
        AddChangeSet(arguments, snapshot, relevantPaths);

        return await ExecuteCachedAsync("brief", arguments, snapshot, cancellationToken);
    }

    public async Task<WikiCommandResult> TraceBackendFlowAsync(
        string query,
        CancellationToken cancellationToken) {
        ArgumentException.ThrowIfNullOrWhiteSpace(query);
        ChangeSetSnapshot snapshot = await snapshots.GetAsync(cancellationToken);
        WikiCommandResult trace = await ExecuteCachedAsync(
            "trace",
            ["-Format", "Json", "-Fast", "-TraceView", "Backend", "-Query", query],
            snapshot,
            cancellationToken);
        if (repositoryRoot is null || trace.StructuredOutput is not { } output) {
            return trace;
        }
        return trace with {
            WriteGuarantees = await new SqliteWriteGuaranteeReader(repositoryRoot)
                .ReadAsync(output, snapshot.Fingerprint, cancellationToken),
        };
    }

    public async Task<WikiCommandResult> GetTestPlanAsync(
        string? intent,
        IReadOnlyList<string>? plannedPaths,
        IReadOnlyList<string>? changedPaths,
        IReadOnlyList<string>? executedChecks,
        string? baseRevision,
        string? headRevision,
        CancellationToken cancellationToken) {
        List<string> arguments = string.IsNullOrWhiteSpace(intent)
            ? ["-Format", "Json"]
            : ["-Format", "Json", "-Objective", intent];
        string[] normalizedChangedPaths = NormalizePaths(changedPaths ?? [], repositoryRoot);
        string[] normalizedPlannedPaths = NormalizePaths(plannedPaths ?? [], repositoryRoot);
        string[] relevantPaths = [.. normalizedChangedPaths.Concat(normalizedPlannedPaths).Distinct(StringComparer.OrdinalIgnoreCase)];
        // The standalone planner can read a private compiled projection before
        // a shared graph marker exists. Track its inputs without adding them to
        // the user's proposed edit or turning an implicit diff into a scope.
        string[] snapshotPaths = relevantPaths.Length == 0 ? [] : [
            .. relevantPaths,
            ".llm-wiki/generated/repository-catalog.json",
            ".llm-wiki/generated/csharp-symbol-index.json",
            ".llm-wiki/generated/frontend-index.json",
            ".llm-wiki/generated/frontend-contract-index.json",
            "docs/architecture/module-dependencies.json",
            "FoodDiary.Web.Client/package.json",
            "FoodDiary.Web.Client/angular.json",
        ];
        long snapshotStarted = Stopwatch.GetTimestamp();
        ChangeSetSnapshot snapshot;
        try {
            snapshot = await snapshots.GetAsync(snapshotPaths, cancellationToken);
        } finally {
            _telemetry.RecordCommandStage("test-plan", "snapshot", Stopwatch.GetElapsedTime(snapshotStarted));
        }
        bool hasRevisionRange = !string.IsNullOrWhiteSpace(baseRevision) && !string.IsNullOrWhiteSpace(headRevision);
        if (hasRevisionRange) {
            baseRevision = PinHeadAlias(baseRevision, snapshot.GitHead);
            headRevision = PinHeadAlias(headRevision, snapshot.GitHead);
        }
        AddRevisionRange(arguments, snapshot, baseRevision, headRevision, relevantPaths);
        if (!AddPaths(arguments, "-ChangedPath", normalizedChangedPaths) && !hasRevisionRange) {
            AddChangeSet(arguments, snapshot, relevantPaths);
        }
        AddPaths(arguments, "-ProposedPath", normalizedPlannedPaths);
        AddPaths(arguments, "-ExecutedCheck", executedChecks);

        if (!hasRevisionRange && !HasScope(arguments)) {
            throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.TestPlanScopeRequired,
                "Provide plannedPaths, changedPaths, or both baseRevision and headRevision when the Git worktree is clean.");
        }

        return await ExecuteCachedAsync("test-plan", arguments, snapshot, cancellationToken, snapshotPaths);
    }

    public Task<DevelopmentContext> GetDevelopmentContextAsync(
        string intent,
        string query,
        string? plannedPath,
        string? baseRevision,
        string? headRevision,
        CancellationToken cancellationToken) =>
        GetDevelopmentContextAsync(intent, query, plannedPath, baseRevision, headRevision, navigationOnly: false, cancellationToken);

    public async Task<DevelopmentContext> GetDevelopmentContextAsync(
        string intent,
        string query,
        string? plannedPath,
        string? baseRevision,
        string? headRevision,
        bool navigationOnly,
        CancellationToken cancellationToken) {
        if (string.IsNullOrWhiteSpace(intent) || string.IsNullOrWhiteSpace(query)) {
            throw new DevelopmentMcpException(DevelopmentMcpErrorCodes.InvalidContextInput,
                "Provide intent, query or both. Each supplied field must contain non-whitespace text.");
        }

        long started = Stopwatch.GetTimestamp();
        DevelopmentContext first = await CollectDevelopmentContextAsync(intent, query, plannedPath, baseRevision, headRevision,
            navigationOnly, settledSnapshot: null, allowGraphRefresh: true, cancellationToken);
        if (!first.NavigationOnly) { return first; }

        ChangeSetSnapshot observed = await snapshots.RefreshAsync(relevantPaths: null, cancellationToken);
        if (string.Equals(observed.Fingerprint, first.SnapshotFingerprint, StringComparison.Ordinal)) { return first; }
        TimeSpan elapsed = Stopwatch.GetElapsedTime(started);
        // A different MCP process may already have published the new snapshot.
        // After a slow lookup or a failed writer, probe SQLite once without
        // starting another build. A stale publication had its own settling check.
        bool probeOnly = first.ContextFallbackReason is "graph-refresh-" + DevelopmentMcpErrorCodes.WikiCommandFailed
            or "snapshot-mismatch";
        bool readOnlyRetry = probeOnly || elapsed >= TimeSpan.FromSeconds(30);
        if (!probeOnly && first.SqlContextSearch is not { Ready: true, Fresh: true } &&
            first.ContextFallbackReason is not ("graph-refresh-" + DevelopmentMcpErrorCodes.SnapshotChanged)) {
            throw SnapshotChanged(first.SnapshotFingerprint, observed.Fingerprint, relevantPaths: null);
        }
        using var retry = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        retry.CancelAfter(readOnlyRetry ? TimeSpan.FromSeconds(3) : TimeSpan.FromSeconds(45) - elapsed);
        long retryStarted = Stopwatch.GetTimestamp();
        try {
            ChangeSetSnapshot settled = observed;
            if (!readOnlyRetry) {
                await Task.Delay(TimeSpan.FromMilliseconds(100), retry.Token);
                settled = await snapshots.RefreshAsync(relevantPaths: null, retry.Token);
            }
            if (string.Equals(observed.Fingerprint, settled.Fingerprint, StringComparison.Ordinal)) {
                // Discard all evidence, including links, and repeat only navigation.
                DevelopmentContext current = await CollectDevelopmentContextAsync(intent, query, plannedPath, baseRevision, headRevision,
                    navigationOnly: true, settled, allowGraphRefresh: !readOnlyRetry, retry.Token);
                // A writer can settle on a newer version during its own bounded retry.
                // CollectDevelopmentContextAsync re-reads Git before selecting *any*
                // evidence from that publication. Validate the actual result again.
                bool advanced = !string.Equals(current.SnapshotFingerprint, settled.Fingerprint, StringComparison.Ordinal);
                if ((readOnlyRetry || advanced) && (current.SqlContextSearch is not { Ready: true, Fresh: true } projection ||
                    !string.Equals(projection.ChangeSetFingerprint, current.SnapshotFingerprint, StringComparison.Ordinal))) {
                    throw SnapshotChanged(first.SnapshotFingerprint, observed.Fingerprint, relevantPaths: null);
                }
                await EnsureSnapshotUnchangedAsync(current.SnapshotFingerprint, relevantPaths: null, retry.Token);
                retry.Token.ThrowIfCancellationRequested();
                if (current.ContextFallbackReason is not ("snapshot-mismatch" or "graph-refresh-" + DevelopmentMcpErrorCodes.SnapshotChanged)) {
                    return current;
                }
            }
        } catch (OperationCanceledException) when (retry.IsCancellationRequested && !cancellationToken.IsCancellationRequested) {
            // An exhausted recovery budget leaves the original snapshot failure intact.
        } finally {
            _telemetry.RecordCommandStage("context-search", "snapshot-retry", Stopwatch.GetElapsedTime(retryStarted));
        }
        cancellationToken.ThrowIfCancellationRequested();
        throw SnapshotChanged(first.SnapshotFingerprint, observed.Fingerprint, relevantPaths: null);
    }

    private async Task<DevelopmentContext> CollectDevelopmentContextAsync(
        string intent,
        string query,
        string? plannedPath,
        string? baseRevision,
        string? headRevision,
        bool navigationOnly,
        ChangeSetSnapshot? settledSnapshot,
        bool allowGraphRefresh,
        CancellationToken cancellationToken) {
        string[] initialRelevantPaths = NormalizePaths([plannedPath], repositoryRoot);
        string? explicitPath = initialRelevantPaths.FirstOrDefault();
        bool hasRevisionRange = !string.IsNullOrWhiteSpace(baseRevision) && !string.IsNullOrWhiteSpace(headRevision);
        var routingStopwatch = Stopwatch.StartNew();
        long generation = Interlocked.Read(ref _refreshGeneration);
        ChangeSetSnapshot fullSnapshot = settledSnapshot ?? await snapshots.GetAsync(relevantPaths: null, cancellationToken);
        WikiContextSearchResult? sqlContext = hasRevisionRange || contextSearch is null
            ? null
            : await SearchSqlContextAsync(
                contextSearch,
                query,
                explicitPath,
                fullSnapshot.Fingerprint,
                cancellationToken);
        string? refreshFailureReason = null;
        bool refreshAttempted = false;
        bool refreshSucceeded = false;
        if (allowGraphRefresh && !hasRevisionRange && contextSearch is not null && ShouldRefreshSqlContext(sqlContext)) {
            // Serialize only publication. All callers (including the writer) then
            // validate their own Git snapshot and search independently.
            async Task<string?> PublishAndReadAsync(CancellationToken writerToken) {
                string? publication;
                long queued = Stopwatch.GetTimestamp();
                // A different process can commit before our worker completes.
                // A waiter needs neither its result nor its checkpoint. Back off
                // between cheap metadata reads and avoid polling Git on a miss.
                string? seen = sqlContext?.ChangeSetFingerprint;
                var reader = contextSearch as SqliteWikiContextSearch;
                int delay = reader is not null && sqlContext?.UnavailableReason is "snapshot-mismatch" or "database-missing"
                    ? 250 : Timeout.Infinite;
                int probes = 0;
                while (!await _refreshGate.WaitAsync(delay, writerToken)) {
                    delay = ++probes >= 32 ? Timeout.Infinite : Math.Min(delay * 2, 4000);
                    string? indexed = await reader!.ReadPublicationAsync(writerToken);
                    if (string.IsNullOrEmpty(indexed) || string.Equals(indexed, seen, StringComparison.Ordinal)) { continue; }
                    seen = indexed;
                    TimeSpan wait = Stopwatch.GetElapsedTime(queued);
                    ChangeSetSnapshot candidate = await snapshots.RefreshAsync(relevantPaths: null, writerToken);
                    if (!string.Equals(candidate.Fingerprint, indexed, StringComparison.Ordinal)) { continue; }
                    WikiContextSearchResult? ready = await SearchSqlContextAsync(
                        contextSearch, query, explicitPath, candidate.Fingerprint, writerToken);
                    if (ready is not { Ready: true, Fresh: true } ||
                        !string.Equals(ready.ChangeSetFingerprint, candidate.Fingerprint, StringComparison.Ordinal)) { continue; }
                    _telemetry.RecordCommandStage("context-search", "graph-wait", wait);
                    fullSnapshot = candidate;
                    sqlContext = ready;
                    return indexed;
                }
                try {
                    _telemetry.RecordCommandStage("context-search", "graph-wait", Stopwatch.GetElapsedTime(queued));
                    if (generation == Interlocked.Read(ref _refreshGeneration)) {
                        refreshAttempted = true;
                        _publishedFingerprint = await RefreshGraphAsync(sqlContext, writerToken);
                        Interlocked.Increment(ref _refreshGeneration);
                    }
                    publication = _publishedFingerprint;
                    generation = Interlocked.Read(ref _refreshGeneration);
                } finally {
                    _refreshGate.Release();
                }
                fullSnapshot = await snapshots.RefreshAsync(relevantPaths: null, writerToken);
                sqlContext = await SearchSqlContextAsync(
                    contextSearch, query, explicitPath, fullSnapshot.Fingerprint, writerToken);
                return publication;
            }

            try {
                string? publication = await PublishAndReadAsync(cancellationToken);
                if (!refreshAttempted && ShouldRefreshSqlContext(sqlContext) &&
                    !HasNewerWorkspace(publication, sqlContext, fullSnapshot)) {
                    // Another writer published while we waited, but its projection
                    // cannot answer this request. Compete once for the next build.
                    publication = await PublishAndReadAsync(cancellationToken);
                }
                if (settledSnapshot is null && routingStopwatch.Elapsed < TimeSpan.FromSeconds(90) &&
                    HasNewerWorkspace(publication, sqlContext, fullSnapshot)) {
                    await Task.Delay(TimeSpan.FromMilliseconds(200), cancellationToken);
                    ChangeSetSnapshot settled = await snapshots.RefreshAsync(relevantPaths: null, cancellationToken);
                    if (string.Equals(settled.Fingerprint, fullSnapshot.Fingerprint, StringComparison.Ordinal)) {
                        using var retry = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                        retry.CancelAfter(TimeSpan.FromSeconds(30));
                        try {
                            await PublishAndReadAsync(retry.Token);
                        } catch (OperationCanceledException) when (retry.IsCancellationRequested && !cancellationToken.IsCancellationRequested) {
                            refreshFailureReason = $"graph-refresh-{DevelopmentMcpErrorCodes.Timeout}";
                        }
                    }
                }
                refreshSucceeded = refreshAttempted && sqlContext is { Ready: true, Fresh: true };
            } catch (DevelopmentMcpException exception) {
                refreshFailureReason = $"graph-refresh-{exception.ErrorCode}";
            }
        }
        bool useSqlContext = sqlContext is { Ready: true, Fresh: true, Candidates.Count: > 0 };
        string? contextUnavailableReason = hasRevisionRange || useSqlContext
            ? null
            : refreshFailureReason ?? sqlContext?.UnavailableReason ??
                (contextSearch is null ? "sqlite-reader-not-configured" : "sqlite-no-candidates");
        string? workspacePath = repositoryRoot is not null && explicitPath is not null
            ? Path.Combine(repositoryRoot, explicitPath)
            : null;
        bool plannedFile = File.Exists(workspacePath) || (explicitPath is not null &&
            !Directory.Exists(workspacePath) && IsIndexedOrRecognizedFile(explicitPath, sqlContext));
        bool requestsFlow = SqliteFlowScopeReader.RequestsFlow(query);
        bool requestsTests = SqliteFlowScopeReader.RequestsTests(query);
        List<DevelopmentContextComponentError> errors = [];
        DevelopmentFlowScope? flowScope = null;
        string[] planningSeeds = initialRelevantPaths;
        string[] expandedScopePaths;
        string[] listedSources = navigationOnly && useSqlContext
            ? [.. sqlContext!.Candidates.Where(c => c.Reasons.Contains(SqliteContextSearchReader.ExplicitSourceReason, StringComparer.Ordinal))
                .Select(c => c.Path)]
            : [];
        if (useSqlContext) {
            expandedScopePaths = [.. initialRelevantPaths
                .Concat(sqlContext!.Candidates.Take(10).Select(candidate => candidate.Path))
                .Concat(listedSources)
                .Distinct(StringComparer.OrdinalIgnoreCase).Take(20)];
            if (!plannedFile && explicitPath is not null) {
                string directoryPrefix = $"{explicitPath}/";
                planningSeeds = [.. expandedScopePaths.Where(path => string.Equals(explicitPath, ".", StringComparison.Ordinal) ||
                    string.Equals(path, explicitPath, StringComparison.OrdinalIgnoreCase) ||
                    path.StartsWith(directoryPrefix, StringComparison.OrdinalIgnoreCase))];
            }
            if (contextSearch is IWikiFlowScopeSearch flowSearch &&
                !HasTestIntent(query) &&
                (requestsFlow ||
                    (requestsTests &&
                        !query.Contains("wiki", StringComparison.OrdinalIgnoreCase) && !query.Contains("вики", StringComparison.OrdinalIgnoreCase)))) {
                string[] flowSeeds = explicitPath is null ? expandedScopePaths : planningSeeds;
                flowScope = await flowSearch.ExpandFlowScopeAsync(query, flowSeeds, sqlContext.QueryTerms,
                    requestsTests, fullSnapshot.Fingerprint, cancellationToken);
                if (flowScope.Ready) {
                    // An anchored flow follows only the planned file. Keep explicitly named
                    // lexical hits visible in compact navigation, separate from graph evidence.
                    IEnumerable<string> namedPaths = navigationOnly && plannedFile
                        ? GetNamedNavigationPaths(query, sqlContext.Candidates)
                        : [];
                    expandedScopePaths = [.. NormalizePaths(initialRelevantPaths.Concat(flowScope.Paths).Concat(namedPaths)).Take(20)];
                } else {
                    errors.Add(new DevelopmentContextComponentError("flow-scope",
                        DevelopmentMcpErrorCodes.ContextSearchUnavailable,
                        $"Indexed flow expansion is unavailable ({flowScope.UnavailableReason}). The lexical scope is retained."));
                }
            }
        } else {
            expandedScopePaths = initialRelevantPaths;
            if (!hasRevisionRange) {
                errors.Add(CreateContextSearchError(contextUnavailableReason!));
            }
        }
        routingStopwatch.Stop();
        // Persist alongside link resolution and planning. Even an exceptional
        // exit must join the write, which can wait on a cross-process mutex.
        await using PendingObservation observation = hasRevisionRange ? default :
            new(Task.Run(() => _telemetry.RecordContextRoute(
                useSqlContext ? ContextRoutingOutcome.SqlitePrimary : ContextRoutingOutcome.SqliteUnavailable,
                contextUnavailableReason,
                routingStopwatch.Elapsed,
                refreshAttempted,
                refreshSucceeded), CancellationToken.None));
        string? exactSource = useSqlContext && explicitPath is null && !requestsFlow && !requestsTests
            ? GetExactSource(query, sqlContext!.Candidates)
            : null;
        string[] planningScopePaths = exactSource is null ? expandedScopePaths : [exactSource];
        if (explicitPath is not null) {
            planningScopePaths = GetAnchoredPlanningPaths(planningSeeds, requestsFlow ? flowScope : null);
        }
        ModuleContractScope? moduleContracts = null;
        bool focusedView = navigationOnly && useSqlContext && explicitPath is null && !requestsFlow && !requestsTests &&
            IsFocusedComponentLookup(query, sqlContext!.Candidates[0]);
        if (useSqlContext && !focusedView && contextSearch is SqliteWikiContextSearch && repositoryRoot is not null) {
            // Contract links are evidence for navigation. They never widen the change plan.
            // A generated client DTO or a page may outrank a real caller.
            // Filter first. Keep an exact source/path anchored and let a
            // question explore a small number of alternative code candidates.
            IEnumerable<string> candidates = explicitPath is null && requestsFlow
                ? sqlContext!.Candidates.Take(5).Select(c => c.Path).Concat(planningScopePaths)
                : planningScopePaths;
            string[] seeds = SelectContractSeeds(candidates, listedSources,
                broadSearch: explicitPath is null && exactSource is null && !requestsFlow);
            if (seeds.Length > 0) {
                moduleContracts = await new SqliteModuleContractReader(repositoryRoot, explicitPath, sqlContext!.QueryTerms, requestsTests)
                    .ReadAsync(seeds, fullSnapshot.Fingerprint, cancellationToken);
                if (!moduleContracts.Ready) {
                    errors.Add(new DevelopmentContextComponentError("module-contracts",
                        DevelopmentMcpErrorCodes.ContextSearchUnavailable,
                        $"Module contract links unavailable ({moduleContracts.UnavailableReason}). Check the contract index and rebuild the graph."));
                }
            }
        }
        if (navigationOnly && !hasRevisionRange) {
            await observation.WaitAsync(cancellationToken);
            string[] layers = InferLayers(expandedScopePaths);
            return new DevelopmentContext(
                fullSnapshot.Fingerprint, fullSnapshot.GitHead, ChangeContext: null, BackendTrace: null, TestPlan: null,
                PartialSuccess: errors.Count > 0, ComponentErrors: errors, ExpandedScopePaths: expandedScopePaths,
                ScopeMismatch: false, EffectiveLayers: layers, CrossLayerScope: layers.Length > 1,
                HeadRevision: fullSnapshot.GitHead, SqlContextSearch: sqlContext,
                ContextRetrievalSource: useSqlContext ? "sqlite" : "unavailable", ContextFallbackReason: contextUnavailableReason,
                FlowScope: flowScope, PlanningScopePaths: [], NavigationOnly: true, ModuleContracts: moduleContracts,
                ExactFileNameMatch: GetFileNameMatch(query, sqlContext));
        }
        ChangeSetSnapshot snapshot = await snapshots
            .GetAsync(planningScopePaths, cancellationToken);
        if (hasRevisionRange) {
            baseRevision = PinHeadAlias(baseRevision, snapshot.GitHead);
            headRevision = PinHeadAlias(headRevision, snapshot.GitHead);
        }

        List<string> briefArguments = [
            "-Format", "Json", "-Compact", "-SkipTestPlan", "-Objective", intent,
        ];
        AddRevisionRange(briefArguments, snapshot, baseRevision, headRevision, planningScopePaths);
        AddPaths(briefArguments, "-ProposedPath", planningScopePaths);

        bool needsRunnableChecks = hasRevisionRange || plannedFile || (explicitPath is not null && requestsTests);
        List<string> testArguments = needsRunnableChecks
            ? ["-Format", "Json", "-Objective", intent]
            : ["-Format", "Json", "-Fast", "-Objective", intent];
        // The SQLite reader already checked the full worktree. We check it again after both planners finish.
        if (!needsRunnableChecks && useSqlContext && !string.IsNullOrWhiteSpace(fullSnapshot.Fingerprint) &&
            string.Equals(sqlContext!.ChangeSetFingerprint, fullSnapshot.Fingerprint, StringComparison.Ordinal)) {
            testArguments.Add("-SkipRefresh");
        }
        bool baselineAvailable = AddRevisionRange(
            testArguments,
            snapshot,
            baseRevision,
            headRevision,
            planningScopePaths);
        if (!hasRevisionRange) {
            AddChangeSet(briefArguments, snapshot, planningScopePaths);
            AddChangeSet(testArguments, snapshot, planningScopePaths);
        }
        AddPaths(testArguments, "-ProposedPath", planningScopePaths);

        Task<WikiCommandResult?> briefTask = ExecuteComponentAsync(
            "brief", briefArguments, snapshot, errors, cancellationToken);
        bool hasTestScope = hasRevisionRange || HasScope(testArguments);
        Task<WikiCommandResult?> testPlanTask = hasTestScope
            ? ExecuteComponentAsync("test-plan", testArguments, snapshot, errors, cancellationToken)
            : Task.FromResult<WikiCommandResult?>(null);
        if (!hasTestScope) {
            errors.Add(new DevelopmentContextComponentError(
                "test-plan",
                DevelopmentMcpErrorCodes.TestPlanScopeRequired,
                "No changed, planned, or traced repository paths were available for test planning."));
        }
        await Task.WhenAll(briefTask, testPlanTask);
        await observation.WaitAsync(cancellationToken);
        await EnsureSnapshotUnchangedAsync(snapshot.Fingerprint, planningScopePaths, cancellationToken);
        if (useSqlContext) {
            await EnsureSnapshotUnchangedAsync(
                fullSnapshot.Fingerprint,
                relevantPaths: null,
                cancellationToken);
        }

        WikiCommandResult? changeContext = await briefTask;
        if (hasRevisionRange && explicitPath is null) {
            planningScopePaths = GetRevisionPaths(changeContext);
            expandedScopePaths = planningScopePaths;
        }
        string[] effectiveLayers = InferLayers(hasRevisionRange
            ? planningScopePaths
            : GetRelevantChangedPaths(snapshot, planningScopePaths).Concat(planningScopePaths));
        string liveRetrievalSource = useSqlContext ? "sqlite" : "unavailable";
        return new DevelopmentContext(
            snapshot.Fingerprint,
            snapshot.GitHead,
            changeContext,
            BackendTrace: null,
            await testPlanTask,
            PartialSuccess: errors.Count > 0,
            ComponentErrors: errors,
            ExpandedScopePaths: expandedScopePaths,
            ScopeMismatch: false,
            EffectiveLayers: effectiveLayers,
            CrossLayerScope: effectiveLayers.Length > 1,
            BaseRevision: baselineAvailable ? baseRevision ?? snapshot.GitHead : null,
            HeadRevision: headRevision ?? snapshot.GitHead,
            BaselineAvailable: baselineAvailable,
            SqlContextSearch: sqlContext,
            ContextRetrievalSource: hasRevisionRange ? "git-range" : liveRetrievalSource,
            ContextFallbackReason: contextUnavailableReason,
            FlowScope: flowScope,
            PlanningScopePaths: planningScopePaths,
            ModuleContracts: moduleContracts, ExactFileNameMatch: GetFileNameMatch(query, sqlContext));
    }

    private readonly record struct PendingObservation(Task? Write) : IAsyncDisposable {
        // The final Git scan must cover changes made while persistence was blocked.
        public async ValueTask WaitAsync(CancellationToken cancellationToken) {
            if (Write is not null) { await Write; }
            cancellationToken.ThrowIfCancellationRequested();
        }

        public ValueTask DisposeAsync() => Write is { IsCompletedSuccessfully: false }
            ? new ValueTask(Write) : ValueTask.CompletedTask;
    }

    // A lower-ranked C# hit on "hydration" or "nutrition" alone is not a
    // dependency of a stylesheet. Keep ordinary discovery for mixed queries.
    internal static bool IsFocusedComponentLookup(string query, WikiContextSearchCandidate top) {
        if (top.Ambiguous || !top.Path.StartsWith("FoodDiary.Web.Client/", StringComparison.Ordinal) ||
            !top.Reasons.Any(reason => reason is "named component styles" or "indexed component consumer")) {
            return false;
        }
        string name = Path.GetFileName(top.Path).ToLowerInvariant();
        string stem = Path.GetFileNameWithoutExtension(name);
        string[] parts = stem.Split('-');
        string[] words = query.ToLowerInvariant().Split([' ', '\t', '\r', '\n', ',', '?'], StringSplitOptions.RemoveEmptyEntries);
        return words.Length > 0 && words.All(word =>
            word is "angular" or "component" or "styles" or "style" or "stylesheet" or "css" or "scss" or
                "consumer" or "consumers" or "usage" or "usages" or "references" or "uses" or "used" or
                "где" or "стили" or "используется" or "используют" ||
            word.EndsWith("component", StringComparison.Ordinal) || word.StartsWith("fd-", StringComparison.Ordinal) ||
            word.Equals(name, StringComparison.Ordinal) || word.Equals(stem, StringComparison.Ordinal) ||
            parts.Contains(word, StringComparer.Ordinal));
    }

    // Keep explicitly listed sources beyond the usual four lexical hits,
    // but only if they are in scope. The reader enforces its twelve-seed
    // limit and needs to see overflow to report truncation.
    internal static string[] SelectContractSeeds(
        IEnumerable<string> candidates, string[] listedSources, bool broadSearch) =>
        [.. candidates.Where(SqliteModuleContractReader.SupportsSeed).Distinct(StringComparer.Ordinal)
            .Where((path, index) => !broadSearch || index < 4 || listedSources.Contains(path, StringComparer.Ordinal))];

    private static IEnumerable<string> GetNamedNavigationPaths(string query, IReadOnlyList<WikiContextSearchCandidate> candidates) {
        var names = Regex.Matches(query.Replace('\\', '/'), @"[\p{L}\p{N}_./-]+",
                RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100))
            .Select(match => match.Value.TrimEnd('.')).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (WikiContextSearchCandidate candidate in candidates.Take(10)) {
            string file = Path.GetFileName(candidate.Path);
            string stem = Path.GetFileNameWithoutExtension(file);
            // A bare word like "source" or "client" is not a file request.
            bool compound = stem.IndexOfAny(['-', '_', '.']) >= 0 || stem.Skip(1).Any(char.IsUpper);
            if (names.Contains(candidate.Path) || names.Contains(file) || (compound && names.Contains(stem))) {
                yield return candidate.Path;
            }
        }
    }

    private static bool? GetFileNameMatch(string query, WikiContextSearchResult? context) {
        string value = query.Trim();
        if (context is not { Ready: true, Fresh: true } || value.Length < 3 ||
            (!value.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) &&
             !value.EndsWith(".ts", StringComparison.OrdinalIgnoreCase) &&
             !(char.IsUpper(value[0]) && value.Skip(1).Any(char.IsUpper))) ||
            value.Any(c => !(char.IsLetterOrDigit(c) || c is '_' or '.' or '-'))) {
            return null;
        }
        return context.Candidates.Any(candidate =>
            Path.GetFileName(candidate.Path).Equals(value, StringComparison.OrdinalIgnoreCase) ||
            Path.GetFileNameWithoutExtension(candidate.Path).Equals(value, StringComparison.OrdinalIgnoreCase));
    }

    private static string? GetExactSource(string query, IReadOnlyList<WikiContextSearchCandidate> candidates) {
        WikiContextSearchCandidate first = candidates[0];
        if (first.Ambiguous || first.SameNameCandidateCount != 1) { return null; }
        string name = Path.GetFileName(first.Path);
        string key = query.Trim();
        if (!key.Equals(name, StringComparison.OrdinalIgnoreCase) &&
            !key.Equals(Path.GetFileNameWithoutExtension(name), StringComparison.OrdinalIgnoreCase)) { return null; }
        return candidates.Skip(1).Any(other => Path.GetFileName(other.Path).Equals(name, StringComparison.OrdinalIgnoreCase))
            ? null : first.Path;
    }

    private static string[] GetRevisionPaths(WikiCommandResult? changeContext) {
        if (changeContext?.StructuredOutput is not { ValueKind: JsonValueKind.Object } output ||
            !output.TryGetProperty("change", out JsonElement change) || change.ValueKind != JsonValueKind.Object ||
            !change.TryGetProperty("paths", out JsonElement paths) || paths.ValueKind != JsonValueKind.Array) {
            return [];
        }
        return NormalizePaths(paths.EnumerateArray().Where(path => path.ValueKind == JsonValueKind.String).Select(path => path.GetString()));
    }

    private static bool IsIndexedOrRecognizedFile(string path, WikiContextSearchResult? searchResult) =>
        Path.GetExtension(path).ToLowerInvariant() is ".cs" or ".csproj" or ".ps1" or ".mjs" or ".cjs" or ".js" or ".jsx" or
            ".ts" or ".tsx" or ".json" or ".md" or ".html" or ".scss" or ".css" or ".yml" or ".yaml" or ".toml" or
            ".props" or ".targets" or ".sql" or ".py" ||
        Path.GetFileName(path).Equals("Dockerfile", StringComparison.OrdinalIgnoreCase) ||
        (searchResult is { Ready: true, Fresh: true } && searchResult.Candidates.Any(candidate =>
            string.Equals(candidate.Path, path, StringComparison.OrdinalIgnoreCase)));

    private static string[] GetAnchoredPlanningPaths(string[] seeds, DevelopmentFlowScope? flowScope) {
        if (flowScope is not { Ready: true }) {
            return seeds;
        }
        const int limit = 20;
        List<string> scope = [.. seeds];
        HashSet<string> seen = [with(StringComparer.OrdinalIgnoreCase), .. seeds];
        ILookup<string, string> targets = flowScope.Links.ToLookup(
            link => link.SourcePath, link => link.TargetPath, StringComparer.OrdinalIgnoreCase);
        for (int index = 0; index < scope.Count && scope.Count < limit; index++) {
            foreach (string target in targets[scope[index]].Where(seen.Add).Take(limit - scope.Count)) {
                scope.Add(target);
            }
        }
        return [.. scope];
    }

    private static DevelopmentContextComponentError CreateContextSearchError(string unavailableReason) {
        string recovery = unavailableReason switch {
            "sqlite-error-5" =>
                "The SQLite projection is locked by its writer. Retry after the graph writer completes.",
            "snapshot-mismatch" or "graph-refresh-" + DevelopmentMcpErrorCodes.SnapshotChanged =>
                "The worktree changed while the projection was refreshed. Retry after the worktree stabilizes.",
            "typescript-projection-incomplete" =>
                "Restore the frontend TypeScript dependency and run ./.llm-wiki/wiki.ps1 graph-build before retrying.",
            "sqlite-no-candidates" =>
                "Refine the query or provide plannedPath to continue with an explicitly bounded scope.",
            _ when unavailableReason.StartsWith("graph-refresh-", StringComparison.Ordinal) =>
                "Run ./.llm-wiki/wiki.ps1 graph-build, resolve the reported refresh failure, and retry.",
            _ =>
                "Run ./.llm-wiki/wiki.ps1 graph-build and retry, or provide plannedPath for bounded context.",
        };
        return new DevelopmentContextComponentError(
            "context-search",
            DevelopmentMcpErrorCodes.ContextSearchUnavailable,
            $"SQLite development-context search is unavailable ({unavailableReason}). {recovery} " +
            "Use trace_backend_flow explicitly only when a backend trace is required.");
    }

    private static async Task<WikiContextSearchResult?> SearchSqlContextAsync(
        IWikiContextSearch contextSearch,
        string query,
        string? plannedPath,
        string expectedChangeSetFingerprint,
        CancellationToken cancellationToken) {
        return await contextSearch.SearchAsync(
            query,
            limit: 20,
            changeType: InferSearchChangeType(plannedPath, query),
            module: null,
            scopePaths: string.IsNullOrWhiteSpace(plannedPath) ? [] : [plannedPath],
            cancellationToken,
            expectedChangeSetFingerprint);
    }

    private async Task<string?> RefreshGraphAsync(WikiContextSearchResult? previous, CancellationToken cancellationToken) {
        // Another MCP process may finish the first build while this request
        // waits for the writer lock. The writer verifies the publication.
        IReadOnlyList<string> arguments = previous?.UnavailableReason is "snapshot-mismatch" or "database-missing"
            ? ["-Format", "Json", "-IfStale"]
            : ["-Format", "Json"];
        WikiCommandResult result = await executor.ExecuteAsync("graph-build", arguments, cancellationToken);
        WikiSessionUsage.RecordGraphPhases(result?.StructuredOutput);
        return result?.StructuredOutput is { ValueKind: JsonValueKind.Object } metadata &&
            metadata.TryGetProperty("changeSetFingerprint", out JsonElement published) &&
            published.ValueKind == JsonValueKind.String ? published.GetString() : null;
    }

    private static bool HasNewerWorkspace(string? publication, WikiContextSearchResult? result, ChangeSetSnapshot snapshot) =>
        result is { UnavailableReason: "snapshot-mismatch", ChangeSetFingerprint: { Length: > 0 } indexed } &&
        !string.Equals(indexed, snapshot.Fingerprint, StringComparison.Ordinal) &&
        string.Equals(publication, indexed, StringComparison.Ordinal);

    private static bool ShouldRefreshSqlContext(WikiContextSearchResult? result) =>
        result is null ||
        string.Equals(result.UnavailableReason, "database-missing", StringComparison.Ordinal) ||
        string.Equals(result.UnavailableReason, "fts-projection-not-ready", StringComparison.Ordinal) ||
        string.Equals(result.UnavailableReason, "typescript-projection-incomplete", StringComparison.Ordinal) ||
        string.Equals(result.UnavailableReason, "snapshot-mismatch", StringComparison.Ordinal) ||
        string.Equals(result.UnavailableReason, "sqlite-error-11", StringComparison.Ordinal) ||
        string.Equals(result.UnavailableReason, "sqlite-error-26", StringComparison.Ordinal);

    private async Task EnsureSnapshotUnchangedAsync(
        string expectedFingerprint,
        IReadOnlyList<string>? relevantPaths,
        CancellationToken cancellationToken) {
        ChangeSetSnapshot current = await snapshots.RefreshAsync(relevantPaths, cancellationToken);
        if (!string.Equals(expectedFingerprint, current.Fingerprint, StringComparison.Ordinal)) {
            throw SnapshotChanged(expectedFingerprint, current.Fingerprint, relevantPaths);
        }
    }

    private static DevelopmentMcpException SnapshotChanged(string expected, string current, IReadOnlyList<string>? relevantPaths) {
        string scope = relevantPaths is { Count: > 0 } ? string.Join(", ", relevantPaths) : "complete worktree";
        return new DevelopmentMcpException(
            DevelopmentMcpErrorCodes.SnapshotChanged,
            "The Git/worktree snapshot changed while development context was being collected. " +
            $"Scope: {scope}. " +
            $"Before: {expected[..Math.Min(12, expected.Length)]}; " +
            $"after: {current[..Math.Min(12, current.Length)]}. Retry the request.");
    }

    private async Task<WikiCommandResult?> ExecuteComponentAsync(
        string command,
        IReadOnlyList<string> arguments,
        ChangeSetSnapshot snapshot,
        List<DevelopmentContextComponentError> errors,
        CancellationToken cancellationToken) {
        try {
            return await ExecuteCachedAsync(command, arguments, snapshot, cancellationToken);
        } catch (DevelopmentMcpException exception) {
            lock (errors) {
                errors.Add(new DevelopmentContextComponentError(command, exception.ErrorCode, exception.Message));
            }
            return null;
        }
    }

    private async Task<WikiCommandResult> ExecuteCachedAsync(
        string command,
        IReadOnlyList<string> arguments,
        ChangeSetSnapshot snapshot,
        CancellationToken cancellationToken,
        string[]? standalonePlanScope = null) {
        async Task<WikiCommandResult> ExecuteFreshAsync() {
            WikiCommandResult result = await executor.ExecuteAsync(command, arguments, cancellationToken);
            if (result is not null && standalonePlanScope is not null) {
                // The aggregate context has its own final snapshot check. A
                // standalone plan must discard races before filling the cache.
                await EnsureSnapshotUnchangedAsync(snapshot.Fingerprint, standalonePlanScope, cancellationToken);
            }
            return result!;
        }

        cancellationToken.ThrowIfCancellationRequested();
        string? fingerprint = PlannerCacheFingerprint(command, snapshot.Fingerprint);
        if (fingerprint is null) { return await ExecuteFreshAsync(); }
        if (_queryCache.TryGet(fingerprint, command, arguments, out WikiCommandResult? cached)) {
            return cached!;
        }

        string key = WikiQueryCache.CreateKey(fingerprint, command, arguments);
        int gateIndex = Convert.ToByte(key[..2], 16) % _queryGates.Length;
        SemaphoreSlim gate = _queryGates[gateIndex];
        long waiting = Stopwatch.GetTimestamp();
        try {
            await gate.WaitAsync(cancellationToken);
        } finally {
            if (command is "test-plan") { _telemetry.RecordCommandStage(command, "cache-wait", Stopwatch.GetElapsedTime(waiting)); }
        }
        try {
            fingerprint = PlannerCacheFingerprint(command, snapshot.Fingerprint);
            if (fingerprint is not null && _queryCache.TryGet(fingerprint, command, arguments, out cached, recordMetrics: false)) {
                if (standalonePlanScope is not null) {
                    await EnsureSnapshotUnchangedAsync(snapshot.Fingerprint, standalonePlanScope, cancellationToken);
                }
                return cached!;
            }
            WikiCommandResult? result = await ExecuteFreshAsync();
            if (result is not null && fingerprint is not null && !HasSatisfiedChecks(result) &&
                string.Equals(fingerprint, PlannerCacheFingerprint(command, snapshot.Fingerprint), StringComparison.Ordinal)) {
                _queryCache.Set(fingerprint, command, arguments, result);
            }
            return result!;
        } finally {
            gate.Release();
        }
    }

    // These inputs can change outside a scoped edit, including when a different
    // session refreshes the graph. Do not add them to the planned change paths.
    private string? PlannerCacheFingerprint(string command, string snapshot) {
        if (repositoryRoot is null || command is not ("brief" or "test-plan")) { return snapshot; }
        try {
            string Digest(string path) {
                string absolute = Path.Combine(repositoryRoot, path);
                return File.Exists(absolute) ? Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(absolute))) : "-";
            }
            List<string> dependencies = [
                Digest(".llm-wiki/policies/change-policies.json"),
                Digest(".llm-wiki/policies/query-indexes.json"),
                Digest(".artifacts/llm-wiki/code-graph/code-graph.fingerprint"),
            ];
            if (command is "test-plan") {
                dependencies.Add(Digest(".llm-wiki/tools/Get-LlmWikiGraphTestPlan.ps1"));
                dependencies.Add(Digest(".llm-wiki/tools/Get-LlmWikiTestPlan.ps1"));
                dependencies.Add(Digest(".llm-wiki/tools/LlmWikiTestSourceScanner.cs"));
            }
            return WikiQueryCache.CreateKey(snapshot, command, dependencies);
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException) {
            return null;
        }
    }

    // Only the planner can validate a receipt and its evidence log on the next call.
    private static bool HasSatisfiedChecks(WikiCommandResult result) =>
        result.Command is "brief" or "test-plan" &&
        result.StructuredOutput is { ValueKind: JsonValueKind.Object } output &&
        output.TryGetProperty(result.Command is "brief" ? "focusedChecks" : "commands", out JsonElement checks) &&
        checks.ValueKind == JsonValueKind.Array && checks.EnumerateArray().Any(check =>
            check.ValueKind == JsonValueKind.Object && check.TryGetProperty("status", out JsonElement status) &&
            status.ValueKind == JsonValueKind.String && status.ValueEquals("satisfied"));

    private static bool AddChangeSet(
        List<string> arguments,
        ChangeSetSnapshot snapshot,
        IReadOnlyList<string>? relevantPaths = null) {
        string[] changedPaths = GetRelevantChangedPaths(snapshot, relevantPaths);
        if (changedPaths.Length == 0) {
            return false;
        }

        AddPaths(arguments, "-ChangedPath", changedPaths);
        return true;
    }

    private static string[] NormalizePaths(IEnumerable<string?> paths, string? repositoryRoot = null) => [.. paths
        .Where(path => !string.IsNullOrWhiteSpace(path))
        .Cast<string>()
        .Select(path => NormalizePath(path, repositoryRoot))
        .Distinct(StringComparer.OrdinalIgnoreCase)];

    private static string NormalizePath(string path, string? repositoryRoot) {
        string normalized = path.Replace('\\', '/');
        if (repositoryRoot is not null) {
            string relativePath;
            try {
                string absolutePath = Path.GetFullPath(normalized, repositoryRoot);
                relativePath = Path.GetRelativePath(repositoryRoot, absolutePath).Replace('\\', '/').TrimEnd('/');
            } catch (Exception exception) when (exception is ArgumentException or NotSupportedException or IOException) {
                throw new DevelopmentMcpException(DevelopmentMcpErrorCodes.InvalidRepositoryPath,
                    "Provide a valid path inside the configured repository checkout.", exception);
            }
            if (relativePath is ".." || relativePath.StartsWith("../", StringComparison.Ordinal) || Path.IsPathRooted(relativePath)) {
                throw new DevelopmentMcpException(DevelopmentMcpErrorCodes.InvalidRepositoryPath,
                    "The requested path is outside the configured repository checkout.");
            }
            return relativePath;
        }
        normalized = normalized.TrimEnd('/');
        while (normalized.StartsWith("./", StringComparison.Ordinal)) {
            normalized = normalized[2..];
        }
        return normalized;
    }

    private static string[] GetRelevantChangedPaths(
        ChangeSetSnapshot snapshot,
        IReadOnlyList<string>? relevantPaths) =>
        relevantPaths is null || relevantPaths.Count == 0
            ? [.. snapshot.ChangedPaths]
            : [.. snapshot.ChangedPaths.Where(path =>
                ChangeSetSnapshotService.IsPathRelevantToScope(path, relevantPaths))];

    private static bool AddPaths(
        List<string> arguments,
        string parameter,
        IReadOnlyList<string>? paths) {
        string[] normalized = [.. (paths ?? [])
            .Where(path => !string.IsNullOrWhiteSpace(path))
            .Distinct(StringComparer.OrdinalIgnoreCase)];
        foreach (string path in normalized) {
            arguments.Add(parameter);
            arguments.Add(path);
        }
        return normalized.Length > 0;
    }

    private static bool HasScope(IReadOnlyList<string> arguments) =>
        arguments.Contains("-ChangedPath", StringComparer.Ordinal) ||
        arguments.Contains("-ProposedPath", StringComparer.Ordinal);

    private static string? PinHeadAlias(string? revision, string gitHead) =>
        string.Equals(revision?.Trim(), "HEAD", StringComparison.OrdinalIgnoreCase) ? gitHead : revision;

    private static bool AddRevisionRange(
        List<string> arguments,
        ChangeSetSnapshot snapshot,
        string? baseRevision,
        string? headRevision,
        IReadOnlyList<string>? relevantPaths = null) {
        if (!string.IsNullOrWhiteSpace(baseRevision) &&
            !string.IsNullOrWhiteSpace(headRevision) &&
            string.Equals(baseRevision, headRevision, StringComparison.OrdinalIgnoreCase)) {
            throw new DevelopmentMcpException(
                DevelopmentMcpErrorCodes.InvalidRevisionRange,
                "baseRevision and headRevision must identify different revisions.");
        }
        bool baselineAvailable = !string.IsNullOrWhiteSpace(baseRevision) ||
            GetRelevantChangedPaths(snapshot, relevantPaths).Length > 0;
        if (baselineAvailable) {
            arguments.Add("-BaseRef");
            arguments.Add(baseRevision ?? snapshot.GitHead);
        } else {
            arguments.Add("-NoBaseline");
        }
        if (!string.IsNullOrWhiteSpace(headRevision)) {
            arguments.Add("-HeadRef");
            arguments.Add(headRevision);
        }
        return baselineAvailable;
    }

    private static string[] InferLayers(IEnumerable<string> paths) => [.. paths
        .Select(InferLayer)
        .Where(layer => layer is not null)
        .Cast<string>()
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .Order(StringComparer.OrdinalIgnoreCase)];

    private static string? InferLayer(string path) {
        string normalized = path.Replace('\\', '/');
        string[] segments = normalized.Split('/');
        if (segments.Length >= 3 &&
            string.Equals(segments[0], "Modules", StringComparison.OrdinalIgnoreCase) &&
            !string.IsNullOrWhiteSpace(segments[1])) {
            if (string.Equals(segments[2], "Presentation", StringComparison.OrdinalIgnoreCase)) {
                return "Api";
            }
            foreach (string layer in new[] { "Application", "Domain", "Infrastructure" }) {
                if (string.Equals(segments[2], layer, StringComparison.OrdinalIgnoreCase)) {
                    return layer;
                }
            }
            return null;
        }
        if (normalized.StartsWith("FoodDiary.Web.Client/", StringComparison.OrdinalIgnoreCase)) {
            return "Frontend";
        }
        if (normalized.StartsWith("FoodDiary.Presentation.Api/", StringComparison.OrdinalIgnoreCase) ||
            normalized.StartsWith("FoodDiary.Web.", StringComparison.OrdinalIgnoreCase)) {
            return "Api";
        }
        if (normalized.StartsWith("FoodDiary.Infrastructure/", StringComparison.OrdinalIgnoreCase)) {
            return "Infrastructure";
        }
        if (normalized.StartsWith("FoodDiary.ReadModel.Composition/", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(normalized, "FoodDiary.ReadModel.Composition", StringComparison.OrdinalIgnoreCase)) {
            return "Infrastructure";
        }
        if (normalized.StartsWith("FoodDiary.Domain/", StringComparison.OrdinalIgnoreCase)) {
            return "Domain";
        }
        if (normalized.StartsWith("FoodDiary.Application", StringComparison.OrdinalIgnoreCase)) {
            return "Application";
        }
        return null;
    }

    private static string InferSearchChangeType(string? plannedPath, string query) {
        if (string.IsNullOrWhiteSpace(plannedPath)) {
            return HasTestIntent(query) ? "Tests" : "Any";
        }
        string normalized = plannedPath.Replace('\\', '/');
        if (normalized.StartsWith("FoodDiary.Web.Client/", StringComparison.OrdinalIgnoreCase)) {
            return "Frontend";
        }
        if (normalized.StartsWith("tests/", StringComparison.OrdinalIgnoreCase) ||
            normalized.Contains("/tests/", StringComparison.OrdinalIgnoreCase)) {
            return "Tests";
        }
        if (InferLayer(normalized) is "Api") { return "Api"; }
        if (normalized.Contains("/Migrations/", StringComparison.OrdinalIgnoreCase) ||
            normalized.Contains("/PersistenceModel/", StringComparison.OrdinalIgnoreCase) ||
            normalized.Contains("/Persistence/", StringComparison.OrdinalIgnoreCase)) {
            return "Database";
        }
        return "Backend";
    }

    private static bool HasTestIntent(string query) {
        string normalized = string.Concat(query.Select(character =>
            char.IsLetterOrDigit(character)
                ? char.ToLowerInvariant(character)
                : ' '));
        string[] terms = normalized.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        bool asksHowWikiPlansTests = terms.FirstOrDefault() is "how" or "как" &&
            terms.Any(term => term is "wiki" or "вики") &&
            terms.Any(term => term.StartsWith("select", StringComparison.Ordinal) ||
                term.StartsWith("choos", StringComparison.Ordinal) ||
                term.StartsWith("plan", StringComparison.Ordinal) ||
                term.StartsWith("выбир", StringComparison.Ordinal) ||
                term.StartsWith("план", StringComparison.Ordinal));
        bool mixedImplementationIntent = terms.Any(term =>
            term is "implementation" or "implement" or "code" or "trace" or "chain" ||
            term.StartsWith("реализац", StringComparison.Ordinal) ||
            term.StartsWith("цепоч", StringComparison.Ordinal) ||
            term.StartsWith("прослед", StringComparison.Ordinal)) ||
            (terms.Contains("flow", StringComparer.Ordinal) && terms.Any(term => term is "client" or "server" or "backend" or "frontend"));
        bool testFirst = terms.FirstOrDefault() is "test" or "tests" or "testing" or "spec" or "specs" ||
            (terms.Length > 1 && terms[0] is "find" or "show" or "найди" or "покажи" &&
                (terms[1] is "test" or "tests" || terms[1].StartsWith("тест", StringComparison.Ordinal)));
        bool asksForBoth = terms.Any(term => term is "and" or "и") &&
            (mixedImplementationIntent || terms.Any(term => term is "handler" or "handlers" or "обработчик" or "обработчики"));
        return !asksHowWikiPlansTests && !asksForBoth && (!mixedImplementationIntent || testFirst) &&
            SqliteFlowScopeReader.RequestsTests(query);
    }
}
