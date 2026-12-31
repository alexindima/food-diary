using System.Globalization;
using System.Text.Json;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
public sealed class ProtocolCompactionTests {
    [Theory]
    [InlineData("absent", "not-assessed")]
    [InlineData("unavailable", "unavailable")]
    [InlineData("partial", "partial")]
    [InlineData("ready", "bounded-evidence")]
    public void FlowCoverageAssessment_DistinguishesUnavailablePartialAndBoundedEvidence(string state, string expected) {
        DevelopmentFlowScope? flow = string.Equals(state, "absent", StringComparison.Ordinal) ? null
            : new DevelopmentFlowScope(!string.Equals(state, "unavailable", StringComparison.Ordinal), [], [],
                string.Equals(state, "partial", StringComparison.Ordinal) ? ["worker"] : [], Truncated: false, DurationMilliseconds: 0);
        var context = new DevelopmentContext("snapshot", "head", ChangeContext: null, BackendTrace: null,
            TestPlan: null, PartialSuccess: false, [], [], ScopeMismatch: false, [], CrossLayerScope: false, FlowScope: flow);

        Assert.Equal(expected, context.FlowCoverageAssessment);
    }

    [Fact]
    public void TraceCompaction_PreservesSemanticHandlerAndHttpEvidence() {
        WikiCommandResult trace = CreateResult("trace", new {
            request = "StartFastingCommand",
            traceDepth = "handler-dependencies-plus-one-interface-hop",
            limitations = new[] { "Source navigation only" },
            unresolvedDependencies = new[] { "TimeProvider" },
            handler = new { path = "StartFastingCommandHandler.cs", line = 12 },
            presentation = new[] { new { path = "FastingController.cs", confidence = "mapping-type" } },
            tests = new[] { new { path = "FastingFeatureTests.Start.cs" } },
        }).ToCompactTrace();
        JsonElement output = trace.StructuredOutput!.Value;
        Assert.Multiple(
            () => Assert.Equal("StartFastingCommand", output.GetProperty("request").GetString()),
            () => Assert.Equal("TimeProvider", output.GetProperty("unresolvedDependencies")[0].GetString()),
            () => Assert.Single(output.GetProperty("limitations").EnumerateArray()),
            () => Assert.Equal("handler-dependencies-plus-one-interface-hop", output.GetProperty("traceDepth").GetString()),
            () => Assert.Equal(12, output["handler"]["line"].GetInt32()),
            () => Assert.Single(output.GetProperty("presentation").EnumerateArray()),
            () => Assert.Single(output.GetProperty("tests").EnumerateArray()));
    }

    [Fact]
    public void TraceCompaction_BoundsNestedDependenciesAndRetainsParentEvidence() {
        WikiCommandResult trace = CreateResult("trace", new {
            nestedDependencies = new[] {
                new { parentPath = "Search.cs", contract = "ICache", status = "source-candidate" },
                new { parentPath = "Search.cs", contract = "IProvider", status = "implementation-not-resolved" },
            },
            nestedDependenciesTruncated = false,
        }).ToCompactTrace(itemLimit: 1);
        JsonElement output = trace.StructuredOutput!.Value;
        Assert.Multiple(
            () => Assert.Single(output.GetProperty("nestedDependencies").EnumerateArray()),
            () => Assert.Equal("Search.cs", output["nestedDependencies"][0]["parentPath"].GetString()),
            () => Assert.True(output.GetProperty("nestedDependenciesTruncated").GetBoolean()),
            () => Assert.True(output.GetProperty("truncated").GetBoolean()));
    }

    [Fact]
    public void TestPlanCompaction_PreservesGraphEvidenceAndReportsTruncation() {
        WikiCommandResult plan = CreateResult("test-plan", new {
            mode = "sqlite-graph-only",
            confidence = "low",
            required = new[] { "BuildWorkflowGuardrailTests.cs", "OtherTests.cs" },
            recommended = new[] { "ConsumerTests.cs" },
            fullRegression = new[] { "Use ordinary test-plan" },
        }).ToCompactTestPlan(itemLimit: 1);
        JsonElement output = plan.StructuredOutput!.Value;
        Assert.Multiple(
            () => Assert.Equal("BuildWorkflowGuardrailTests.cs", output.GetProperty("required")[0].GetString()),
            () => Assert.Equal("ConsumerTests.cs", output.GetProperty("recommended")[0].GetString()),
            () => Assert.Equal("low", output.GetProperty("confidence").GetString()),
            () => Assert.True(output.GetProperty("truncated").GetBoolean()));
    }

    [Fact]
    public void DevelopmentContext_CompactionAndRawRemoval_TransformNestedResults() {
        WikiCommandResult change = CreateResult("brief", new { change = new { paths = new[] { "one.cs" } } });
        WikiCommandResult trace = CreateResult("trace", new { symbols = new[] { new { path = "one.cs" } } });
        WikiCommandResult plan = CreateResult("test-plan", new { commands = new[] { "dotnet test focused" } });
        WikiContextSearchResult search = new(
            Authority: "wiki",
            Reader: "sqlite",
            Ready: true,
            IndexedDocuments: 25,
            Fingerprint: "fingerprint",
            UpdatedAtUtc: "now",
            ChangeSetFingerprint: "change",
            GitHead: "head",
            Fresh: true,
            QueryTerms: [.. Enumerable.Range(1, 30).Select(index => $"term-{index.ToString(CultureInfo.InvariantCulture)}")],
            Candidates: [.. Enumerable.Range(1, 25).Select(index => new WikiContextSearchCandidate(
                Rank: index,
                Path: $"path-{index.ToString(CultureInfo.InvariantCulture)}.cs",
                RecordType: "code",
                Category: "csharp",
                Score: 100 - index,
                LexicalRank: 1d / index,
                Reasons: []))],
            QueryDurationMilliseconds: 2.5);
        var context = new DevelopmentContext(
            SnapshotFingerprint: "snapshot",
            GitHead: "head",
            ChangeContext: change,
            BackendTrace: trace,
            TestPlan: plan,
            PartialSuccess: false,
            ComponentErrors: [],
            ExpandedScopePaths: [.. Enumerable.Range(1, 25).Select(index => $"scope-{index.ToString(CultureInfo.InvariantCulture)}")],
            ScopeMismatch: false,
            EffectiveLayers: ["Application"],
            CrossLayerScope: false,
            SqlContextSearch: search,
            FlowScope: new DevelopmentFlowScope(Ready: true, [],
                [.. Enumerable.Range(1, 50).Select(_ => new DevelopmentFlowLink("source.cs", "target.cs", "type-reference", "Name"))],
                ["worker"], Truncated: false, DurationMilliseconds: 1),
            PlanningScopePaths: [.. Enumerable.Range(1, 25).Select(index => $"planned-{index.ToString(CultureInfo.InvariantCulture)}.cs")]);

        DevelopmentContext compact = context.ToCompact(includeRawOutput: true);
        DevelopmentContext withoutRaw = context.WithoutRawOutput();
        WikiContextSearchResult compactSearch = Assert.IsType<WikiContextSearchResult>(compact.SqlContextSearch);

        Assert.Multiple(
            () => Assert.Equal(20, compact.ExpandedScopePaths.Count),
            () => Assert.Equal(context.ExpandedScopePaths.Take(3), compact.SuggestedStartingPaths, StringComparer.Ordinal),
            () => Assert.Equal(compact.ExpandedScopePaths, compact.SuggestedStartingPaths.Concat(compact.AdditionalCandidatePaths), StringComparer.Ordinal),
            () => Assert.Equal(17, compact.AdditionalCandidatePaths.Count),
            () => Assert.Equal(context.PlanningScopePaths!.Take(20), compact.PlanningScopePaths!, StringComparer.Ordinal),
            () => Assert.Contains("verify the edit scope in source", compact.ScopeInterpretation, StringComparison.Ordinal),
            () => Assert.Equal(24, compactSearch.QueryTerms.Count),
            () => Assert.Equal(20, compactSearch.Candidates.Count),
            () => Assert.Equal(40, compact.FlowScope!.Links.Count),
            () => Assert.True(compact.FlowScope!.Truncated),
            () => Assert.Equal("partial", compact.FlowCoverageAssessment),
            () => Assert.Contains(compact.RetrievalWarnings, warning => warning.Contains("worker", StringComparison.Ordinal)),
            () => Assert.Equal("raw", compact.ChangeContext!.RawOutput),
            () => Assert.Null(withoutRaw.ChangeContext!.RawOutput),
            () => Assert.Null(withoutRaw.BackendTrace!.RawOutput),
            () => Assert.Null(withoutRaw.TestPlan!.RawOutput),
            () => Assert.Equal(context.PlanningScopePaths, withoutRaw.PlanningScopePaths));
    }

    [Fact]
    public void CompactFlow_KeepsEvidenceForLaterTargetsAndSignalsEitherBudget() {
        var worker = new DevelopmentFlowLink("source.cs", "worker.cs", "mediator-dispatch", "Dispatch");
        IEnumerable<DevelopmentFlowLink> links = Enumerable.Range(1, 40).Select(i =>
            new DevelopmentFlowLink("source.cs", "endpoint.cs", "type-reference", i.ToString(CultureInfo.InvariantCulture)));
        var flow = new DevelopmentFlowScope(Ready: true, ["endpoint.cs", "worker.cs"], [.. links, worker], [],
            Truncated: false, DurationMilliseconds: 1);
        var context = new DevelopmentContext("snapshot", "head", ChangeContext: null, BackendTrace: null,
            TestPlan: null, PartialSuccess: false, [], [], ScopeMismatch: false, [], CrossLayerScope: false, FlowScope: flow);
        DevelopmentFlowScope compact = Assert.IsType<DevelopmentFlowScope>(context.ToCompact().FlowScope);
        DevelopmentFlowScope paths = flow with {
            Paths = [.. Enumerable.Range(1, 21).Select(i => i.ToString(CultureInfo.InvariantCulture))],
            Links = [],
        };
        DevelopmentFlowScope pathsOnly = Assert.IsType<DevelopmentFlowScope>((context with { FlowScope = paths }).ToCompact().FlowScope);

        Assert.Multiple(
            () => Assert.Equal([.. flow.Links.Take(39), worker], compact.Links),
            () => Assert.True(compact.Truncated),
            () => Assert.False(flow.Truncated),
            () => Assert.Equal(41, flow.Links.Count),
            () => Assert.Equal(20, pathsOnly.Paths.Count),
            () => Assert.True(pathsOnly.Truncated));
    }

    [Fact]
    public void CompactNavigation_ExactContractRetainsAllDeclarationsInFileAndOriginalCounts() {
        const string path = "Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs";
        ModuleContractLink declaration = new("RecentItems", "IRecentItemUsageRecorder", path,
            ["CreateMealCommandHandler.cs", "UpdateMealCommandHandler.cs"], ["MealsFeatureTests.cs"]);
        ModuleContractLink sibling = declaration with { Symbol = "UsageRecord" };
        ModuleContractLink dependency = new("Users", "UserId", "Modules/Users/Domain.Contracts/UserId.cs", [path], []);
        ModuleContractScope contracts = new(Ready: true, [declaration, dependency, sibling], Truncated: false,
            AmbiguousContracts: 1, MatchingContracts: 3);
        DevelopmentContext context = CreateNavigation(path, contracts);

        ModuleContractScope compact = Assert.IsType<ModuleContractScope>(context.ToCompact().ModuleContracts);

        Assert.Multiple(
            () => Assert.Equal([declaration, sibling], compact.Links),
            () => Assert.True(compact.Truncated),
            () => Assert.Equal(1, compact.CompactOmittedLinks),
            () => Assert.Equal(["compact"], compact.TruncationReasons),
            () => Assert.Null(contracts.CompactOmittedLinks),
            () => Assert.Null(contracts.TruncationReasons),
            () => Assert.Contains(context.ToCompact().RetrievalWarnings,
                text => text.Contains("includeDetailedContext", StringComparison.Ordinal)),
            () => Assert.Equal(3, compact.MatchingContracts),
            () => Assert.Equal(1, compact.AmbiguousContracts),
            () => Assert.Same(contracts, context.WithoutRawOutput().ModuleContracts),
            () => Assert.False(contracts.Truncated),
            () => Assert.Equal([declaration, dependency, sibling], contracts.Links));
    }

    [Fact]
    public void CompactNavigation_ExactModelKeepsItsDirectCrossModuleChildButDropsUnrelatedModels() {
        const string parent = "Modules/Meals/Contracts/Models/MealProjectionReadModel.cs";
        const string child = "Modules/Meals/Contracts/Models/MealItemProjectionReadModel.cs";
        ModuleContractLink declaration = new("Meals", "MealProjectionReadModel", parent, ["ExportDiaryQueryHandler.cs"], []);
        ModuleContractLink item = new("Meals", "MealItemProjectionReadModel", child, ["DiaryPdfGenerator.cs"], [],
            OwnerReferencePaths: [parent], OwnerReferenceCount: 1);
        ModuleContractLink indirect = item with {
            Symbol = "MealNutrient",
            DeclarationPath = "Modules/Meals/Contracts/Models/MealNutrient.cs",
            OwnerReferencePaths = [child],
            TestCount = 5,
        };
        ModuleContractScope contracts = new(Ready: true, [declaration, item, indirect], Truncated: true, 0, MatchingContracts: 3) {
            TruncationReasons = ["tests"],
        };
        ModuleContractScope compact = Assert.IsType<ModuleContractScope>(CreateNavigation(parent, contracts).ToCompact().ModuleContracts);
        Assert.Multiple(
            () => Assert.Equal([declaration, item], compact.Links),
            () => Assert.Equal(1, compact.CompactOmittedLinks),
            () => Assert.Equal(3, compact.MatchingContracts),
            () => Assert.Equal(["compact"], compact.TruncationReasons));
    }

    [Fact]
    public void CompactNavigation_ExactPortRetainsEvidenceThroughItsImplementation() {
        const string path = "Modules/Users/Contracts/IUserCleanup.cs";
        ModuleContractLink declaration = new("Users", "IUserCleanup", path, ["RunCleanupJob.cs"], []);
        ModuleContractLink participant = new("Users", "IParticipant", "Modules/Users/Contracts/IParticipant.cs",
            ["MealCleanup.cs"], [], Via: new ModuleContractBridge(path, "IUserCleanup", path, "UserCleanup.cs"));
        ModuleContractLink dependency = new("Users", "UserId", "Modules/Users/Domain.Contracts/UserId.cs", [path], []);
        ModuleContractScope contracts = new(Ready: true, [declaration, participant, dependency], Truncated: false,
            AmbiguousContracts: 0, MatchingContracts: 3);
        ModuleContractScope compact = Assert.IsType<ModuleContractScope>(CreateNavigation(path, contracts).ToCompact().ModuleContracts);
        Assert.Multiple(
            () => Assert.Equal([declaration, participant], compact.Links),
            () => Assert.Equal(1, compact.CompactOmittedLinks),
            () => Assert.True(compact.Truncated),
            () => Assert.Equal(3, compact.MatchingContracts));
    }

    [Fact]
    public void CompactNavigation_ReportsOnlyPathLimitsAffectingVisibleLinks() {
        const string path = "Modules/RecentItems/Contracts/IRecentItemUsageRecorder.cs";
        ModuleContractLink declaration = new("RecentItems", "IRecentItemUsageRecorder", path,
            ["Create.cs"], ["FirstTests.cs"], ConsumerCount: 1, TestCount: 3);
        ModuleContractLink dependency = new("Users", "UserId", "Modules/Users/Contracts/UserId.cs",
            [path], [], ConsumerCount: 100, ConsumerAreaCount: 15, HandlerTestCount: 30);
        ModuleContractScope contracts = new(Ready: true, [declaration, dependency], Truncated: true, AmbiguousContracts: 0, MatchingContracts: 2) {
            TruncationReasons = ["consumers", "handler-tests", "tests", "transaction-calls"],
        };
        DevelopmentContext context = CreateNavigation(path, contracts);
        ModuleContractScope compact = Assert.IsType<ModuleContractScope>(context.ToCompact().ModuleContracts);
        Assert.Multiple(
            () => Assert.Equal(["tests", "transaction-calls", "compact"], compact.TruncationReasons),
            () => Assert.True(compact.Truncated),
            () => Assert.Equal(1, compact.CompactOmittedLinks),
            () => Assert.Equal(["consumers", "handler-tests", "tests", "transaction-calls"], contracts.TruncationReasons));
    }

    [Fact]
    public void CompactNavigation_DistinguishesUnsampledSymbolsFromRecoverableLinks() {
        const string path = "Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs";
        ModuleContractLink declaration = new("RecentItems", "IRecentItemUsageRecorder", path, ["CreateMeal.cs"], []);
        ModuleContractLink other = new("Products", "IProductReader", "Modules/Products/Contracts/IProductReader.cs", [path], []);
        ModuleContractScope contracts = new(Ready: true, [declaration, other], Truncated: true, AmbiguousContracts: 0,
            MatchingContracts: 3) {
            AdditionalContractSymbols = ["IRecipeReader"],
            TruncationReasons = ["links"],
        };
        DevelopmentContext detailed = CreateNavigation(path, contracts);
        DevelopmentContext compact = detailed.ToCompact();
        Assert.Multiple(
            () => Assert.Equal(1, compact.ModuleContracts!.CompactOmittedLinks),
            () => Assert.Equal(["links", "compact"], compact.ModuleContracts!.TruncationReasons),
            () => Assert.Equal(["links"], detailed.ModuleContracts!.TruncationReasons),
            () => Assert.Equal(["IRecipeReader"], compact.ModuleContracts!.AdditionalContractSymbols),
            () => Assert.Contains(compact.RetrievalWarnings, text => text.Contains("includeDetailedContext", StringComparison.Ordinal)),
            () => Assert.Contains(compact.RetrievalWarnings, text => text.Contains("additionalContractSymbols", StringComparison.Ordinal)),
            () => Assert.DoesNotContain(detailed.RetrievalWarnings, text => text.Contains("includeDetailedContext", StringComparison.Ordinal)),
            () => Assert.Contains(detailed.RetrievalWarnings, text => text.Contains("additionalContractSymbols", StringComparison.Ordinal)));
    }

    [Fact]
    public void CompactNavigation_LeavesIncidentalIdsInTheDetailedSampleAndKeepsSpecificEvidence() {
        const string store = "Modules/Ai/Infrastructure/Persistence/FoodRecognitionJobStore.cs";
        ModuleContractLink reservation = new("Meals", "IsMealRecognitionReservedQuery",
            "Modules/Meals/Contracts/IsMealRecognitionReservedQuery.cs", [store], ["SharedAiContextIntegrationTests.cs"],
            ConsumerCount: 1, ConsumerAreaCount: 1);
        ModuleContractLink user = new("Users", "UserId", "Modules/Users/Domain.Contracts/ValueObjects/Ids/UserId.cs",
            [store, "Reader.cs", "Writer.cs", "Job.cs"], [], ConsumerCount: 868, ConsumerAreaCount: 38);
        ModuleContractLink image = user with {
            OwnerModule = "Images",
            Symbol = "ImageAssetId",
            DeclarationPath = "Modules/Images/Contracts/ValueObjects/Ids/ImageAssetId.cs",
            ConsumerCount = 75,
            ConsumerAreaCount = 6,
        };
        ModuleContractLink meal = user with {
            OwnerModule = "Meals",
            Symbol = "MealId",
            DeclarationPath = "Modules/Meals/Domain.Contracts/ValueObjects/Ids/MealId.cs",
            ConsumerCount = 20,
            ConsumerAreaCount = 4,
        };
        ModuleContractLink port = user with { Symbol = "IResolveUserId", DeclarationPath = "Modules/Users/Contracts/IResolveUserId.cs" };
        ModuleContractScope contracts = new(Ready: true, [reservation, user, image, meal, port], Truncated: true,
            AmbiguousContracts: 1, MatchingContracts: 9);
        DevelopmentContext context = CreateNavigation(store, contracts, ambiguous: true) with { ExactFileNameMatch = null };
        DevelopmentContext compact = context.ToCompact();
        ModuleContractScope result = Assert.IsType<ModuleContractScope>(compact.ModuleContracts);
        Assert.Multiple(
            () => Assert.Equal([reservation, meal, port], result.Links),
            () => Assert.True(result.Truncated),
            () => Assert.Equal(2, result.CompactOmittedLinks),
            () => Assert.Equal(9, result.MatchingContracts),
            () => Assert.Equal(1, result.AmbiguousContracts),
            () => Assert.Contains(compact.RetrievalWarnings, text => text.Contains("includeDetailedContext", StringComparison.Ordinal)),
            () => Assert.Same(contracts, context.WithoutRawOutput().ModuleContracts),
            () => Assert.Same(contracts, (context with { NavigationOnly = false }).ToCompact().ModuleContracts));
    }

    [Fact]
    public void CompactNavigation_PreservesRequestedIdentifiersAndNeverRemovesTheOnlyEvidence() {
        const string store = "Modules/Ai/Infrastructure/FoodRecognitionJobStore.cs";
        ModuleContractLink user = new("Users", "UserId", "Modules/Users/Domain.Contracts/ValueObjects/Ids/UserId.cs",
            [store, "Reader.cs", "Writer.cs", "Job.cs"], [], ConsumerCount: 868, ConsumerAreaCount: 38);
        ModuleContractLink image = user with {
            Symbol = "ImageAssetId",
            OwnerModule = "Images",
            DeclarationPath = "Modules/Images/Contracts/ValueObjects/Ids/ImageAssetId.cs",
        };
        ModuleContractScope ids = new(Ready: true, [user, image], Truncated: true, AmbiguousContracts: 0, MatchingContracts: 2);
        DevelopmentContext context = CreateNavigation(store, ids) with { ExactFileNameMatch = null };
        DevelopmentContext named = context with { SqlContextSearch = context.SqlContextSearch! with { QueryTerms = ["userid"] } };
        DevelopmentContext anchored = context with { ExpandedScopePaths = [image.DeclarationPath, store] };
        ModuleContractScope single = ids with { Links = [user], MatchingContracts = 1 };
        Assert.Multiple(
            () => Assert.Same(ids, context.ToCompact().ModuleContracts),
            () => Assert.Same(single, (context with { ModuleContracts = single }).ToCompact().ModuleContracts),
            () => Assert.Equal([user], named.ToCompact().ModuleContracts!.Links),
            () => Assert.Equal([image], anchored.ToCompact().ModuleContracts!.Links));
    }

    [Fact]
    public void CompactNavigation_PreservesHandlerDependenciesAndUnfocusedLookups() {
        const string path = "Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs";
        const string handler = "Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs";
        ModuleContractLink declaration = new("RecentItems", "IRecentItemUsageRecorder", path, [handler], []);
        ModuleContractLink dependency = new("Users", "UserId", "Modules/Users/Domain.Contracts/UserId.cs", [path, handler], []);
        ModuleContractScope contracts = new(Ready: true, [declaration, dependency], Truncated: false,
            AmbiguousContracts: 0, MatchingContracts: 2);
        DevelopmentContext context = CreateNavigation(path, contracts);

        Assert.Multiple(
            () => Assert.Same(contracts, CreateNavigation(handler, contracts).ToCompact().ModuleContracts),
            () => Assert.Same(contracts, CreateNavigation(path, contracts, ambiguous: true).ToCompact().ModuleContracts),
            () => Assert.Same(contracts, (context with { NavigationOnly = false }).ToCompact().ModuleContracts),
            () => Assert.Same(contracts, (context with { ExactFileNameMatch = null }).ToCompact().ModuleContracts),
            () => Assert.Same(contracts, (context with { ExpandedScopePaths = [handler, path] }).ToCompact().ModuleContracts));
    }

    private static DevelopmentContext CreateNavigation(string path, ModuleContractScope contracts, bool ambiguous = false) {
        WikiContextSearchResult search = new("wiki", "sqlite", Ready: true, 2, "index", "now", "change", "head", Fresh: true, [],
            [new(1, path, "code", "csharp", 100, -1, ["exact file identity"], Ambiguous: ambiguous)], 1);
        return new DevelopmentContext("snapshot", "head", ChangeContext: null, BackendTrace: null, TestPlan: null,
            PartialSuccess: false, [], [path], ScopeMismatch: false, [], CrossLayerScope: false,
            SqlContextSearch: search, NavigationOnly: true, ModuleContracts: contracts, ExactFileNameMatch: true);
    }

    private static WikiCommandResult CreateResult(string command, object structured) =>
        new(
            command,
            "raw",
            JsonSerializer.SerializeToElement(structured),
            "repository",
            "head",
            ["line"],
            ["one.cs"],
            ["dotnet test focused"],
            []);
}
