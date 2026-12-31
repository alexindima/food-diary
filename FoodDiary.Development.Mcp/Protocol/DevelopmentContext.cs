using FoodDiary.Development.Mcp.Wiki;

namespace FoodDiary.Development.Mcp.Protocol;

public sealed record DevelopmentContext(
    string SnapshotFingerprint,
    string GitHead,
    WikiCommandResult? ChangeContext,
    WikiCommandResult? BackendTrace,
    WikiCommandResult? TestPlan,
    bool PartialSuccess,
    IReadOnlyList<DevelopmentContextComponentError> ComponentErrors,
    IReadOnlyList<string> ExpandedScopePaths,
    bool ScopeMismatch,
    IReadOnlyList<string> EffectiveLayers,
    bool CrossLayerScope,
    string? BaseRevision = null,
    string? HeadRevision = null,
    bool BaselineAvailable = false,
    WikiContextSearchResult? SqlContextSearch = null,
    string ContextRetrievalSource = "sqlite",
    string? ContextFallbackReason = null,
    DevelopmentFlowScope? FlowScope = null,
    IReadOnlyList<string>? PlanningScopePaths = null,
    bool NavigationOnly = false,
    ModuleContractScope? ModuleContracts = null,
    bool? ExactFileNameMatch = null) {
    public IReadOnlyList<string> SuggestedStartingPaths => ExpandedScopePaths.Take(3).ToArray();
    public IReadOnlyList<string> AdditionalCandidatePaths => ExpandedScopePaths.Skip(3).ToArray();
    public string ScopeInterpretation => NavigationOnly
        ? "Read suggested starting paths and follow contract links in source. Request a plan with the confirmed path."
        : "Read suggested starting paths first and verify the edit scope in source. The planning scope lists the paths used by the brief and test planner. An unscoped Git range gets its paths from the committed diff.";

    public string RetrievalAssessment => ContextRetrievalSource is "git-range" ? "git-range" : SqlContextSearch switch {
        not { Ready: true, Fresh: true, Candidates.Count: > 0 } => "unavailable",
        { Candidates: var candidates } when candidates[0].Confidence is "low" or "unknown" => "low-confidence",
        { Candidates: var candidates } when candidates[0].Ambiguous => "ambiguous",
        _ => "ranked-candidates",
    };

    public string FlowCoverageAssessment => FlowScope switch {
        null => "not-assessed",
        { Ready: false } => "unavailable",
        { MissingStages.Count: > 0 } => "partial",
        _ => "bounded-evidence",
    };

    public IReadOnlyList<string> RetrievalWarnings {
        get {
            IReadOnlyList<string> warnings = RetrievalAssessment switch {
                "low-confidence" => ["The leading source candidate has low confidence. Refine the query or inspect the candidates; this does not establish whether the requested feature exists."],
                "ambiguous" => ["The leading source candidate is ambiguous. Inspect alternatives before choosing an edit scope."],
                "unavailable" => ["No fresh ranked source candidates are available. Inspect component errors or provide a planned path."],
                _ => [],
            };
            if (ExactFileNameMatch is false) {
                warnings = [.. warnings, "No exact file name among ranked candidates. Check symbol declarations in source before using an alternative."];
            }
            if (ModuleContracts?.CompactOmittedLinks is > 0) {
                warnings = [.. warnings, "Compact navigation omits some dependencies or widely shared identifiers. Set includeDetailedContext to true for the other sampled contract links."];
            }
            if (ModuleContracts?.AdditionalContractSymbols is { Count: > 0 }) {
                warnings = [.. warnings, "Some contracts are outside the sample even in detailed context. Query a symbol from moduleContracts.additionalContractSymbols individually to inspect its links."];
            }
            return FlowScope is { Ready: true, MissingStages.Count: > 0 } flow
                ? [.. warnings, $"The bounded flow scope has no source evidence for these stages: {string.Join(", ", flow.MissingStages)}. Continue discovery before choosing an edit scope."]
                : warnings;
        }
    }

    public DevelopmentContext WithoutRawOutput() => this with {
        ChangeContext = ChangeContext?.WithoutRawOutput(),
        BackendTrace = BackendTrace?.WithoutRawOutput(),
        TestPlan = TestPlan?.WithoutRawOutput(),
    };

    public DevelopmentContext ToCompact(bool includeRawOutput = false) => this with {
        ChangeContext = ChangeContext?.ToCompactChangeContext(includeRawOutput: includeRawOutput),
        BackendTrace = BackendTrace?.ToCompactTrace(includeRawOutput: includeRawOutput),
        TestPlan = TestPlan?.ToCompactTestPlan(includeRawOutput: includeRawOutput),
        ExpandedScopePaths = ExpandedScopePaths.Take(20).ToArray(),
        PlanningScopePaths = PlanningScopePaths?.Take(20).ToArray(),
        ModuleContracts = CompactContracts(),
        SqlContextSearch = NavigationOnly && SqlContextSearch is { } ranked
            ? ranked.ToCompact() with { Candidates = ranked.Candidates.Take(3).ToArray() }
            : SqlContextSearch?.ToCompact(),
        FlowScope = CompactFlow(),
    };

    private DevelopmentFlowScope? CompactFlow() {
        const int pathLimit = 20;
        const int linkLimit = 40;
        if (FlowScope is not { } flow || (flow.Paths.Count <= pathLimit && flow.Links.Count <= linkLimit)) {
            return FlowScope;
        }
        // Keep evidence for each reachable target before filling the remaining
        // slots in discovery order. One busy endpoint can otherwise hide a worker.
        HashSet<string> targets = [with(StringComparer.OrdinalIgnoreCase)];
        HashSet<int> keep = [];
        for (int i = 0; i < flow.Links.Count && keep.Count < linkLimit; i++) {
            if (targets.Add(flow.Links[i].TargetPath)) { keep.Add(i); }
        }
        for (int i = 0; i < flow.Links.Count && keep.Count < linkLimit; i++) { keep.Add(i); }
        return flow with {
            Paths = [.. flow.Paths.Take(pathLimit)],
            Links = [.. keep.Order().Select(i => flow.Links[i])],
            Truncated = true,
        };
    }

    private ModuleContractScope? CompactContracts() {
        if (!NavigationOnly ||
            ModuleContracts is not { Ready: true, Links.Count: > 1 } contracts ||
            SqlContextSearch is not { Ready: true, Fresh: true, Candidates.Count: > 0 } ranked) {
            return ModuleContracts;
        }

        // A planned path can anchor navigation to a different file than the first ranked hit.
        WikiContextSearchCandidate first = ranked.Candidates[0];
        ModuleContractLink[] focused = [];
        if (ExactFileNameMatch is true && !first.Ambiguous && first.SameNameCandidateCount == 1 &&
            ExpandedScopePaths.Count > 0 && string.Equals(first.Path, ExpandedScopePaths[0], StringComparison.Ordinal)) {
            bool model = ModuleContractLink.IsModuleModel(first.Path);
            focused = [.. contracts.Links.Where(link =>
                string.Equals(link.DeclarationPath, first.Path, StringComparison.Ordinal) ||
                string.Equals(link.Via?.DeclarationPath, first.Path, StringComparison.Ordinal) ||
                (model && ModuleContractLink.IsModuleModel(link.DeclarationPath) &&
                    link.OwnerReferencePaths?.Contains(first.Path, StringComparer.Ordinal) is true))];
        }

        // Keep explicit identifiers and never turn a sample of only IDs into
        // an empty result. Detailed navigation retains the complete sample.
        if (focused.Length == 0) {
            focused = [.. contracts.Links.Where(link => !link.IsBroadIdentifier ||
                ranked.QueryTerms.Contains(link.Symbol, StringComparer.OrdinalIgnoreCase) ||
                ExpandedScopePaths.Contains(link.DeclarationPath, StringComparer.OrdinalIgnoreCase))];
        }
        if (focused.Length == 0 || focused.Length == contracts.Links.Count) { return contracts; }
        // A hidden UserId can have thousands of references. Report the
        // limits that still affect visible links separately from compacting.
        bool Applies(string limit) => limit switch {
            "consumers" => focused.Any(l => l.ConsumerCount > l.ConsumerPaths.Count),
            "implementations" => focused.Any(l => l.ImplementationCount > (l.ImplementationPaths?.Count ?? 0)),
            "owner-references" => focused.Any(l => l.OwnerReferenceCount > (l.OwnerReferencePaths?.Count ?? 0)),
            "tests" => focused.Any(l => l.TestCount > l.TestPaths.Count),
            "handler-tests" => focused.Any(l => l.HandlerTestCount > (l.HandlerTestPaths?.Count ?? 0)),
            _ => true,
        };
        return contracts with {
            Links = focused,
            Truncated = true,
            CompactOmittedLinks = contracts.Links.Count - focused.Length,
            TruncationReasons = [.. (contracts.TruncationReasons ?? []).Where(Applies), "compact"],
        };
    }
}
