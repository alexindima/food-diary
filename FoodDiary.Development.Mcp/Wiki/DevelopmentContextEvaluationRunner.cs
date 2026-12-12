using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using FoodDiary.Development.Mcp.Protocol;

namespace FoodDiary.Development.Mcp.Wiki;

internal static class DevelopmentContextEvaluationRunner {
    private static readonly JsonSerializerOptions InputOptions = new(JsonSerializerDefaults.Web);
    private static readonly JsonSerializerOptions OutputOptions = new(JsonSerializerDefaults.Web) {
        WriteIndented = true,
    };

    [ExcludeFromCodeCoverage]
    public static async Task RunAsync(
        WikiQueryService queries,
        string corpusPath,
        TextWriter output,
        CancellationToken cancellationToken) {
        ArgumentNullException.ThrowIfNull(queries);
        ArgumentException.ThrowIfNullOrWhiteSpace(corpusPath);
        ArgumentNullException.ThrowIfNull(output);

        string resolvedCorpusPath = Path.GetFullPath(corpusPath);
        FileStream corpusStream = File.OpenRead(resolvedCorpusPath);
        await using IAsyncDisposable corpusStreamDisposal = corpusStream;
        EvaluationCorpus? corpus = await JsonSerializer.DeserializeAsync<EvaluationCorpus>(
            corpusStream,
            InputOptions,
            cancellationToken);
        Validate(corpus);

        List<EvaluationResult> results = [];
        foreach (EvaluationCase evaluationCase in corpus!.Cases) {
            var stopwatch = Stopwatch.StartNew();
            DevelopmentContext context = await queries.GetDevelopmentContextAsync(
                evaluationCase.Intent,
                evaluationCase.Query,
                evaluationCase.PlannedPath,
                baseRevision: null,
                headRevision: null,
                cancellationToken);
            stopwatch.Stop();

            IReadOnlyList<WikiContextSearchCandidate> sqlCandidates = context.SqlContextSearch?.Candidates ?? [];

            bool scopeHit = evaluationCase.ExpectedPaths.Any(expected =>
                context.ExpandedScopePaths.Contains(expected, StringComparer.OrdinalIgnoreCase));
            bool sqlTopTenHit = sqlCandidates
                .Take(10)
                .Any(candidate => evaluationCase.ExpectedPaths.Contains(
                    candidate.Path,
                    StringComparer.OrdinalIgnoreCase));
            bool expectedLayersPresent = evaluationCase.ExpectedLayers.All(expected =>
                context.EffectiveLayers.Contains(expected, StringComparer.OrdinalIgnoreCase));
            bool completeBundle = !context.PartialSuccess &&
                context.ChangeContext is not null &&
                context.TestPlan is not null;
            bool focusedChecksPresent = HasFocusedChecks(context.TestPlan);
            bool explainableRanking = sqlCandidates.Count > 0 &&
                sqlCandidates.Take(10).All(candidate => candidate.Reasons.Count > 0);
            WikiContextSearchCandidate? topCandidate = sqlCandidates.Count > 0
                ? sqlCandidates[0]
                : null;
            bool lowConfidenceTopResult = string.Equals(
                topCandidate?.Confidence,
                "low",
                StringComparison.OrdinalIgnoreCase);
            bool ambiguousTopResult = topCandidate?.Ambiguous is true;
            bool preciseRanking = (evaluationCase.MaximumExpectedRank is null ||
                sqlCandidates.Take(evaluationCase.MaximumExpectedRank.Value)
                    .Any(candidate => evaluationCase.ExpectedPaths.Contains(candidate.Path, StringComparer.OrdinalIgnoreCase))) &&
                !sqlCandidates.Take(3).Any(candidate =>
                    (evaluationCase.ForbiddenTopPathPrefixes ?? []).Any(prefix => candidate.Path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)));
            bool namedTestsPresent = (evaluationCase.ExpectedTestPaths ?? []).All(path => HasNamedTest(context.TestPlan, path));
            bool requiredScopePathsPresent = (evaluationCase.RequiredScopePaths ?? []).All(path => context.ExpandedScopePaths.Contains(path, StringComparer.OrdinalIgnoreCase));
            bool contractPresent = evaluationCase.RequiredContract is not { } required ||
                (context.ModuleContracts is { Ready: true } contracts && contracts.Links.Any(link =>
                    string.Equals(link.DeclarationPath, required.DeclarationPath, StringComparison.Ordinal) &&
                    required.ConsumerPaths.All(path => link.ConsumerPaths.Contains(path, StringComparer.Ordinal))));
            bool contextBundleReady = scopeHit && sqlTopTenHit && expectedLayersPresent &&
                completeBundle && focusedChecksPresent && explainableRanking && preciseRanking && namedTestsPresent && requiredScopePathsPresent &&
                contractPresent;
            bool unplannedQuery = string.IsNullOrWhiteSpace(evaluationCase.PlannedPath);
            int compactCharacters = JsonSerializer.Serialize(context.ToCompact(), OutputOptions).Length;
            results.Add(new EvaluationResult(
                evaluationCase.Id,
                string.Equals(context.ContextRetrievalSource, "sqlite", StringComparison.Ordinal),
                context.ContextFallbackReason,
                scopeHit,
                sqlTopTenHit,
                completeBundle,
                focusedChecksPresent,
                expectedLayersPresent,
                explainableRanking,
                lowConfidenceTopResult,
                ambiguousTopResult,
                contextBundleReady,
                unplannedQuery,
                context.ExpandedScopePaths.Count,
                compactCharacters,
                Math.Round(stopwatch.Elapsed.TotalMilliseconds, 2, MidpointRounding.AwayFromZero),
                [.. context.ComponentErrors.Select(error => $"{error.Component}:{error.ErrorCode}")],
                [.. context.ExpandedScopePaths.Take(20)], preciseRanking, namedTestsPresent, requiredScopePathsPresent,
                [.. (evaluationCase.RequiredScopePaths ?? []).Where(path =>
                    !context.ExpandedScopePaths.Contains(path, StringComparer.OrdinalIgnoreCase))],
                context.FlowScope?.DurationMilliseconds, contractPresent,
                [.. context.ModuleContracts?.Links.Select(link => link.Symbol) ?? []]));
        }

        double sqlitePrimaryRate = Rate(results.Count(result => result.SqlitePrimary), results.Count);
        double scopeRecallRate = Rate(results.Count(result => result.ScopeHit), results.Count);
        double sqlTopTenRecallRate = Rate(results.Count(result => result.SqlTopTenHit), results.Count);
        double completeBundleRate = Rate(results.Count(result => result.CompleteBundle), results.Count);
        double focusedChecksRate = Rate(results.Count(result => result.FocusedChecksPresent), results.Count);
        double expectedLayersRate = Rate(results.Count(result => result.ExpectedLayersPresent), results.Count);
        double explainableRankingRate = Rate(results.Count(result => result.ExplainableRanking), results.Count);
        double contextBundleReadyRate = Rate(results.Count(result => result.ContextBundleReady), results.Count);
        double unplannedQueryRate = Rate(results.Count(result => result.UnplannedQuery), results.Count);
        double lowConfidenceTopResultRate = Rate(results.Count(result => result.LowConfidenceTopResult), results.Count);
        double ambiguousTopResultRate = Rate(results.Count(result => result.AmbiguousTopResult), results.Count);
        double averageExpandedScopePaths = Math.Round(
            results.Average(result => result.ExpandedScopePathCount),
            2,
            MidpointRounding.AwayFromZero);
        double[] durations = [.. results.Select(result => result.DurationMilliseconds).Order()];
        int p95Index = Math.Max(0, (int)Math.Ceiling(durations.Length * 0.95) - 1);
        double p95DurationMilliseconds = durations[p95Index];
        double[] warmDurations = [.. results.Skip(1).Select(result => result.DurationMilliseconds).Order()];
        if (warmDurations.Length == 0) {
            warmDurations = durations;
        }
        int warmP95Index = Math.Max(0, (int)Math.Ceiling(warmDurations.Length * 0.95) - 1);
        double warmP95DurationMilliseconds = warmDurations[warmP95Index];
        double coldStartDurationMilliseconds = results[0].DurationMilliseconds;
        int maximumCompactCharacters = results.Max(result => result.CompactCharacters);
        bool passed = results.All(result => result.PreciseRanking && result.NamedTestsPresent && result.RequiredScopePathsPresent && result.RequiredContractPresent) &&
            sqlitePrimaryRate >= corpus.Thresholds.MinimumSqlitePrimaryRate &&
            scopeRecallRate >= corpus.Thresholds.MinimumScopeRecallRate &&
            sqlTopTenRecallRate >= corpus.Thresholds.MinimumSqlTopTenRecallRate &&
            completeBundleRate >= corpus.Thresholds.MinimumCompleteBundleRate &&
            focusedChecksRate >= corpus.Thresholds.MinimumFocusedChecksRate &&
            expectedLayersRate >= corpus.Thresholds.MinimumExpectedLayersRate &&
            explainableRankingRate >= (corpus.Thresholds.MinimumExplainableRankingRate ?? 1.0) &&
            contextBundleReadyRate >= (corpus.Thresholds.MinimumContextBundleReadyRate ?? 0.8) &&
            unplannedQueryRate >= (corpus.Thresholds.MinimumUnplannedQueryRate ?? 0.0) &&
            averageExpandedScopePaths <= corpus.Thresholds.MaximumAverageExpandedScopePaths &&
            p95DurationMilliseconds <= corpus.Thresholds.MaximumP95DurationMilliseconds &&
            warmP95DurationMilliseconds <= (corpus.Thresholds.MaximumWarmP95DurationMilliseconds ??
                corpus.Thresholds.MaximumP95DurationMilliseconds) &&
            maximumCompactCharacters <= corpus.Thresholds.MaximumCompactCharacters;
        var evaluation = new {
            schemaVersion = 1,
            corpusPath = resolvedCorpusPath.Replace('\\', '/'),
            passed,
            caseCount = results.Count,
            metrics = new {
                sqlitePrimaryRate,
                scopeRecallRate,
                sqlTopTenRecallRate,
                completeBundleRate,
                focusedChecksRate,
                expectedLayersRate,
                explainableRankingRate,
                contextBundleReadyRate,
                unplannedQueryRate,
                lowConfidenceTopResultRate,
                ambiguousTopResultRate,
                averageExpandedScopePaths,
                p95DurationMilliseconds,
                warmP95DurationMilliseconds,
                coldStartDurationMilliseconds,
                maximumCompactCharacters,
            },
            thresholds = corpus.Thresholds,
            failures = results.Where(result => !result.SqlitePrimary || !result.ScopeHit ||
                !result.SqlTopTenHit || !result.CompleteBundle || !result.FocusedChecksPresent ||
                !result.ExpectedLayersPresent || !result.ExplainableRanking || !result.ContextBundleReady).ToArray(),
            results,
        };
        string json = JsonSerializer.Serialize(evaluation, OutputOptions);
        await output.WriteAsync(json.AsMemory(), cancellationToken);
        await output.WriteLineAsync(ReadOnlyMemory<char>.Empty, cancellationToken);
    }

    private static double Rate(int count, int total) => Math.Round(
        (double)count / total,
        4,
        MidpointRounding.AwayFromZero);

    private static bool HasNamedTest(WikiCommandResult? testPlan, string path) {
        if (testPlan?.StructuredOutput is not { ValueKind: JsonValueKind.Object } output) { return false; }
        string[] fields = ["required", "recommended", "focusedTests", "focusedTestFiles", "focusedTestDetails"];
        return fields.Any(field => output.TryGetProperty(field, out JsonElement items) && items.ValueKind == JsonValueKind.Array &&
            items.EnumerateArray().Any(item => {
                string? candidatePath = null;
                if (item.ValueKind == JsonValueKind.String) { candidatePath = item.GetString(); } else if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty("path", out JsonElement testPath)) { candidatePath = testPath.GetString(); }
                return string.Equals(candidatePath, path, StringComparison.OrdinalIgnoreCase);
            }));
    }

    private static bool HasFocusedChecks(WikiCommandResult? testPlan) {
        if (testPlan is null) {
            return false;
        }
        if (testPlan.RequiredChecks.Count > 0) {
            return true;
        }
        if (testPlan.StructuredOutput is not { ValueKind: JsonValueKind.Object } output) {
            return false;
        }
        string[] checkProperties = ["commands", "requiredChecks", "required", "recommended", "focusedTests"];
        return checkProperties.Any(name =>
            output.TryGetProperty(name, out JsonElement checks) &&
            checks.ValueKind == JsonValueKind.Array &&
            checks.GetArrayLength() > 0);
    }

    private static void Validate(EvaluationCorpus? corpus) {
        if (corpus is null || corpus.SchemaVersion != 1 || corpus.Cases.Length == 0) {
            throw new InvalidDataException("Unsupported development-context evaluation schema.");
        }
        if (corpus.Cases.Any(evaluationCase =>
            string.IsNullOrWhiteSpace(evaluationCase.Id) ||
            string.IsNullOrWhiteSpace(evaluationCase.Intent) ||
            string.IsNullOrWhiteSpace(evaluationCase.Query) ||
            evaluationCase.ExpectedPaths.Length == 0 ||
            (evaluationCase.RequiredContract is { } contract &&
             (string.IsNullOrWhiteSpace(contract.DeclarationPath) || contract.ConsumerPaths is not { Length: > 0 })) ||
            evaluationCase.MaximumExpectedRank is < 1 or > 20)) {
            throw new InvalidDataException("Development-context evaluation contains an invalid case.");
        }
        if (corpus.Cases.Select(evaluationCase => evaluationCase.Id)
            .Distinct(StringComparer.Ordinal)
            .Count() != corpus.Cases.Length) {
            throw new InvalidDataException("Development-context evaluation contains duplicate case ids.");
        }
    }

    private sealed record EvaluationCorpus(
        int SchemaVersion,
        EvaluationThresholds Thresholds,
        EvaluationCase[] Cases);

    private sealed record EvaluationThresholds(
        double MinimumSqlitePrimaryRate,
        double MinimumScopeRecallRate,
        double MinimumSqlTopTenRecallRate,
        double MinimumCompleteBundleRate,
        double MinimumFocusedChecksRate,
        double MinimumExpectedLayersRate,
        double MaximumAverageExpandedScopePaths,
        double MaximumP95DurationMilliseconds,
        int MaximumCompactCharacters,
        double? MinimumExplainableRankingRate = null,
        double? MinimumContextBundleReadyRate = null,
        double? MinimumUnplannedQueryRate = null,
        double? MaximumWarmP95DurationMilliseconds = null);

    private sealed record EvaluationCase(
        string Id,
        string Intent,
        string Query,
        string? PlannedPath,
        string[] ExpectedPaths,
        string[] ExpectedLayers,
        int? MaximumExpectedRank = null,
        string[]? ForbiddenTopPathPrefixes = null,
        string[]? ExpectedTestPaths = null,
        string[]? RequiredScopePaths = null,
        ExpectedContract? RequiredContract = null);

    private sealed record ExpectedContract(string DeclarationPath, string[] ConsumerPaths);

    private sealed record EvaluationResult(
        string Id,
        bool SqlitePrimary,
        string? FallbackReason,
        bool ScopeHit,
        bool SqlTopTenHit,
        bool CompleteBundle,
        bool FocusedChecksPresent,
        bool ExpectedLayersPresent,
        bool ExplainableRanking,
        bool LowConfidenceTopResult,
        bool AmbiguousTopResult,
        bool ContextBundleReady,
        bool UnplannedQuery,
        int ExpandedScopePathCount,
        int CompactCharacters,
        double DurationMilliseconds,
        string[] ComponentErrors,
        string[] ExpandedScopePaths,
        bool PreciseRanking,
        bool NamedTestsPresent,
        bool RequiredScopePathsPresent,
        string[] MissingRequiredScopePaths,
        double? FlowExpansionDurationMilliseconds,
        bool RequiredContractPresent,
        string[] ReturnedContracts);
}
