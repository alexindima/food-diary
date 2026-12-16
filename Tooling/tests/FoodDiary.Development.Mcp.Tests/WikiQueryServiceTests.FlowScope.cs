using System.Text.Json;
using FoodDiary.Development.Mcp.Infrastructure;
using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class WikiQueryServiceTests {
    [Fact]
    public async Task GetDevelopmentContextAsync_GroundsRunnablePlanInExplicitFile() {
        const string source = "scripts/ai/task-frontend-workspace.mjs";
        const string incidental = "FoodDiary.Web.Client/projects/fooddiary-admin/src/app/features/admin-moderation/dialog.ts";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with {
                Candidates = [new WikiContextSearchCandidate(1, incidental, "code", "typescript", 60, -1, ["lexical match"])],
            });

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Fix local workspace config", "Where is the admin environment generated?", source, CancellationToken.None);

        Assert.Contains(incidental, result.ExpandedScopePaths, StringComparer.Ordinal);
        Assert.Equal([source], result.ToCompact().PlanningScopePaths);
        Assert.False(result.CrossLayerScope);
        await _executor.Received(1).ExecuteAsync("brief", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(source, StringComparer.Ordinal) && !args.Contains(incidental, StringComparer.Ordinal)), CancellationToken.None);
        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(source, StringComparer.Ordinal) && !args.Contains(incidental, StringComparer.Ordinal) &&
            !args.Contains("-Fast", StringComparer.Ordinal)), CancellationToken.None);
    }

    [Theory]
    [InlineData("FoodDiary.slnx", "Tooling/tests/FoodDiary.ArchitectureTests/ProjectDependencyMatrixTests.cs", "Where are development MCP tests declared in the solution?")]
    [InlineData("FoodDiary.Web.Client/Dockerfile", "FoodDiary.Web.Client/src/app/shared/api/image-upload.service.spec.ts", "Where does the Angular frontend image copy nginx.conf?")]
    public async Task GetDevelopmentContextAsync_UsesActualFileIdentityOutsideIndexedExtensions(
        string source, string incidental, string query) {
        string repositoryRoot = RepositoryRootResolver.Resolve();
        Assert.True(File.Exists(Path.Combine(repositoryRoot, source)));
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with {
                Candidates = [new WikiContextSearchCandidate(1, incidental, "code", "test", 60, -1, ["lexical match"])],
            });

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search, repositoryRoot: repositoryRoot)
            .GetDevelopmentContextAsync("Update the explicit repository file", query, source, CancellationToken.None);

        Assert.Contains(incidental, result.ExpandedScopePaths, StringComparer.Ordinal);
        Assert.Equal([source], result.PlanningScopePaths);
        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(source, StringComparer.Ordinal) && !args.Contains(incidental, StringComparer.Ordinal) &&
            !args.Contains("-Fast", StringComparer.Ordinal)), CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_UsesRunnablePlanWithinExplicitDirectoryWhenAskedForTests() {
        const string directory = "scripts/ai";
        const string source = "scripts/ai/task-frontend-workspace.mjs";
        const string incidental = "FoodDiary.Web.Client/scripts/angular-metadata-coverage.mjs";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with {
                Candidates = [
                    new WikiContextSearchCandidate(1, source, "code", "javascript", 90, -1, ["symbol match"]),
                    new WikiContextSearchCandidate(2, incidental, "code", "javascript", 60, -1, ["lexical match"]),
                ],
            });

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Fix the native Node workspace preparation and verify its tests",
                "Where is prepareTaskFrontendWorkspace declared and what is the exact Node test command?", directory, CancellationToken.None);

        Assert.Contains(incidental, result.ExpandedScopePaths, StringComparer.Ordinal);
        Assert.Equal([directory, source], result.PlanningScopePaths);
        Assert.False(result.CrossLayerScope);
        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(directory, StringComparer.Ordinal) && args.Contains(source, StringComparer.Ordinal) &&
            !args.Contains(incidental, StringComparer.Ordinal) && !args.Contains("-Fast", StringComparer.Ordinal)), CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_FollowsOnlyFlowLinksReachableFromExplicitFile() {
        const string source = "Modules/Products/Presentation/Features/Products/ProductsController.cs";
        const string handler = "Modules/Products/Application/Queries/GetProduct/GetProductQueryHandler.cs";
        const string reader = "FoodDiary.ReadModel.Composition/Products/ProductReader.cs";
        const string incidental = "Modules/Admin/Application/AdminAuditService.cs";
        const string unrelated = "Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/AdminAuditTests.cs";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch, IWikiFlowScopeSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with {
                Candidates = [new WikiContextSearchCandidate(1, incidental, "code", "csharp", 60, -1, ["lexical match"])],
            });
        ((IWikiFlowScopeSearch)search).ExpandFlowScopeAsync(Arg.Any<string>(), Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<IReadOnlyList<string>>(), Arg.Any<bool>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new DevelopmentFlowScope(Ready: true, [incidental, unrelated, reader, handler], [
                new DevelopmentFlowLink(handler, reader, "interface-implementation", "IProductReader"),
                new DevelopmentFlowLink(incidental, unrelated, "type-consumer", "AdminAuditService"),
                new DevelopmentFlowLink(source, handler, "mediator-dispatch", "GetProductQuery"),
            ], [], Truncated: false, DurationMilliseconds: 1));

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Investigate product reads", "Trace the product read flow", source, CancellationToken.None);

        Assert.Contains(incidental, result.ExpandedScopePaths, StringComparer.Ordinal);
        Assert.Equal([source, handler, reader], result.PlanningScopePaths);
        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(source, StringComparer.Ordinal) && args.Contains(handler, StringComparer.Ordinal) &&
            args.Contains(reader, StringComparer.Ordinal) && !args.Contains(incidental, StringComparer.Ordinal) &&
            !args.Contains(unrelated, StringComparer.Ordinal)), CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_PinsExplicitFileHistoryWithoutWorkspaceOverlay() {
        const string source = "FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs";
        WikiQueryService service = new(_executor, _snapshots);

        await service.GetDevelopmentContextAsync("Inspect a committed change", "Where is a test plan built?", source,
            baseRevision: "previous", headRevision: "HEAD", cancellationToken: CancellationToken.None);

        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains("previous", StringComparer.Ordinal) && args.Contains("abc123", StringComparer.Ordinal) &&
            args.Contains(source, StringComparer.Ordinal) && !args.Contains("-ChangedPath", StringComparer.Ordinal) &&
            !args.Contains("-Fast", StringComparer.Ordinal)), CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_UsesGitDiffForRevisionRangeWithoutAPlannedPath() {
        const string target = "FoodDiary.Web.Client/src/app/features/meals/lib/quick-meal.service.spec.ts";
        const string livePath = "FoodDiary.Web.Client/src/app/features/meals/lib/quick/quick-meal.service.spec.ts";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with {
                Candidates = [new WikiContextSearchCandidate(1, livePath, "code", "test", 100, -1, ["lexical match"])],
            });
        WikiCommandResult historicalBrief = CreateResult("brief", [target, livePath]) with {
            StructuredOutput = JsonSerializer.SerializeToElement(new { change = new { paths = new[] { target } } }),
        };
        _executor.ExecuteAsync("brief", Arg.Any<IReadOnlyList<string>>(), CancellationToken.None).Returns(historicalBrief);
        _executor.ExecuteAsync("test-plan", Arg.Any<IReadOnlyList<string>>(), CancellationToken.None).Returns(CreateResult("test-plan", [target]));

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Check quick meal defaults", "Where are quick meal defaults tested?", plannedPath: null,
                baseRevision: "8a7376489~1", headRevision: "8a7376489", cancellationToken: CancellationToken.None);

        Assert.Multiple(
            () => Assert.False(result.PartialSuccess),
            () => Assert.Equal("git-range", result.ContextRetrievalSource),
            () => Assert.Equal("git-range", result.RetrievalAssessment),
            () => Assert.Equal([target], result.ExpandedScopePaths),
            () => Assert.Equal([target], result.PlanningScopePaths),
            () => Assert.Equal(["Frontend"], result.EffectiveLayers),
            () => Assert.Null(result.SqlContextSearch));
        foreach (string command in new[] { "brief", "test-plan" }) {
            await _executor.Received(1).ExecuteAsync(command, Arg.Is<IReadOnlyList<string>>(args =>
                args.Contains("-BaseRef", StringComparer.Ordinal) && args.Contains("8a7376489~1", StringComparer.Ordinal) &&
                args.Contains("-HeadRef", StringComparer.Ordinal) && args.Contains("8a7376489", StringComparer.Ordinal) &&
                !args.Contains("-ChangedPath", StringComparer.Ordinal) && !args.Contains("-ProposedPath", StringComparer.Ordinal) &&
                !args.Contains("-Fast", StringComparer.Ordinal)), CancellationToken.None);
        }
        await search.DidNotReceive().SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>());
    }

    [Theory]
    [InlineData("./FoodDiary.Web.Client/Dockerfile")]
    [InlineData(@".\FoodDiary.Web.Client\Dockerfile")]
    public async Task GetDevelopmentContextAsync_CanonicalizesDotRelativePaths(string plannedPath) {
        const string source = "FoodDiary.Web.Client/Dockerfile";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true));

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search,
            repositoryRoot: RepositoryRootResolver.Resolve()).GetDevelopmentContextAsync("Fix the Angular image build",
            "Where does the Angular image copy nginx.conf?", plannedPath, CancellationToken.None);

        Assert.Equal([source], result.PlanningScopePaths);
        Assert.Equal(["Frontend"], result.EffectiveLayers);
        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(source, StringComparer.Ordinal) && !args.Contains(plannedPath, StringComparer.Ordinal)), CancellationToken.None);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_UsesRepositoryRelativeIdentityForAnAbsoluteSource() {
        const string source = "scripts/ai/task-frontend-workspace.mjs";
        string repositoryRoot = RepositoryRootResolver.Resolve();
        string absolutePath = Path.Combine(repositoryRoot, source);
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search, repositoryRoot: repositoryRoot);

        DevelopmentContext result = await service.GetDevelopmentContextAsync("Fix the admin workspace",
            "Where does prepareTaskFrontendWorkspace generate environment.admin.ts?", absolutePath, CancellationToken.None);

        Assert.Equal([source], result.PlanningScopePaths);
        foreach (string command in new[] { "brief", "test-plan" }) {
            await _executor.Received(1).ExecuteAsync(command, Arg.Is<IReadOnlyList<string>>(args =>
                args.Contains(source, StringComparer.Ordinal) && !args.Contains(absolutePath, StringComparer.OrdinalIgnoreCase) &&
                !args.Contains("-Fast", StringComparer.Ordinal)), CancellationToken.None);
        }
    }

    [Fact]
    public async Task DirectWikiPlanning_CanonicalizesBothAbsolutePathLists() {
        const string planned = "scripts/ai/task-frontend-workspace.mjs";
        const string changed = "scripts/ai/task-runtime.test.mjs";
        string repositoryRoot = RepositoryRootResolver.Resolve();
        string absolutePlanned = Path.Combine(repositoryRoot, planned);
        string absoluteChanged = Path.Combine(repositoryRoot, changed);
        WikiQueryService service = new(_executor, _snapshots, repositoryRoot: repositoryRoot);

        await service.GetChangeContextAsync("Fix workspace setup", absolutePlanned, compact: false, CancellationToken.None);
        await service.GetTestPlanAsync("Fix workspace setup", [absolutePlanned], [absoluteChanged], executedChecks: null, CancellationToken.None);

        await _executor.Received(1).ExecuteAsync("brief", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(planned, StringComparer.Ordinal) && !args.Contains(absolutePlanned, StringComparer.OrdinalIgnoreCase)), CancellationToken.None);
        await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args =>
            args.Contains(planned, StringComparer.Ordinal) && args.Contains(changed, StringComparer.Ordinal) &&
            !args.Contains(absolutePlanned, StringComparer.OrdinalIgnoreCase) && !args.Contains(absoluteChanged, StringComparer.OrdinalIgnoreCase)), CancellationToken.None);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GetTestPlanAsync_RejectsAnOutOfCheckoutPath(bool useAbsolutePath) {
        string repositoryRoot = RepositoryRootResolver.Resolve();
        string outside = useAbsolutePath ? Path.GetFullPath("../wiki-audit-scope.mjs", repositoryRoot) : "../wiki-audit-scope.mjs";
        WikiQueryService service = new(_executor, _snapshots, repositoryRoot: repositoryRoot);

        DevelopmentMcpException error = await Assert.ThrowsAsync<DevelopmentMcpException>(() => service.GetTestPlanAsync(
            "Check checkout scope", [outside], changedPaths: null, executedChecks: null, CancellationToken.None));

        Assert.Equal("invalid_repository_path", error.ErrorCode);
        await _executor.DidNotReceive().ExecuteAsync(Arg.Any<string>(), Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_LabelsModulePresentationAsApi() {
        const string source = "Modules/Products/Presentation/Controllers/ProductsController.cs";
        IWikiContextSearch search = Substitute.For<IWikiContextSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true));
        WikiQueryService service = new(_executor, _snapshots, contextSearch: search, repositoryRoot: RepositoryRootResolver.Resolve());

        DevelopmentContext result = await service.GetDevelopmentContextAsync("Review Products REST endpoint mapping",
            "Where is the ProductsController HTTP route mapped?", source, CancellationToken.None);

        Assert.Equal([source], result.PlanningScopePaths);
        Assert.Equal(["Api"], result.EffectiveLayers);
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_CompactAnchoredFlowKeepsNamedSourcesAlongsideTests() {
        const string anchor = ".llm-wiki/tools/code-graph.mjs";
        const string tests = ".llm-wiki/tools/code-graph-inputs.test.mjs";
        const string helper = ".llm-wiki/tools/code-graph-inputs.mjs";
        const string maintenance = ".llm-wiki/tools/code-graph-maintenance.mjs";
        const string query = "collectGraphInputs inspectProjectionOwnership source inventory code-graph-maintenance code-graph-inputs tests";
        string[] paths = [
            "tools/Get-TestPlan.ps1", "tools/Get-GraphTestPlan.ps1", maintenance, helper,
            "tools/source.mjs", "tools/code-graph-input.mjs", "tools/graph-inputs.mjs", tests,
        ];
        IWikiContextSearch search = Substitute.For<IWikiContextSearch, IWikiFlowScopeSearch>();
        search.SearchAsync(query, Arg.Any<int>(), "Backend", Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true) with {
                Candidates = [.. paths.Select((path, index) =>
                    new WikiContextSearchCandidate(index + 1, path, "code", "script", 100 - index, -1, ["lexical match"]))],
            });
        DevelopmentFlowScope flow = new(Ready: true, [anchor, tests], [], ["handler"], Truncated: false, DurationMilliseconds: 1);
        ((IWikiFlowScopeSearch)search).ExpandFlowScopeAsync(query, Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<IReadOnlyList<string>>(), includeTests: true, Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns(flow);

        DevelopmentContext result = (await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Inspect source inventory", query, anchor, baseRevision: null, headRevision: null,
                navigationOnly: true, cancellationToken: CancellationToken.None)).ToCompact();

        Assert.NotNull(result.SqlContextSearch);
        Assert.NotNull(result.FlowScope);
        Assert.Multiple(
            () => Assert.Equal([anchor, tests, maintenance, helper], result.ExpandedScopePaths),
            () => Assert.Equal(paths.Take(3), result.SqlContextSearch.Candidates.Select(candidate => candidate.Path), StringComparer.Ordinal),
            () => Assert.Equal(flow.Paths, result.FlowScope.Paths),
            () => Assert.Empty(result.PlanningScopePaths!));
    }

    [Fact]
    public async Task GetDevelopmentContextAsync_TestOnlyFlowQueryDoesNotExpandProductionScope() {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch, IWikiFlowScopeSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true));
        await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Inspect tests", "tests for the stock reservation flow", plannedPath: null, CancellationToken.None);
        await ((IWikiFlowScopeSearch)search).DidNotReceive().ExpandFlowScopeAsync(Arg.Any<string>(),
            Arg.Any<IReadOnlyList<string>>(), Arg.Any<IReadOnlyList<string>>(), Arg.Any<bool>(), Arg.Any<string>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task GetDevelopmentContextAsync_UsesFreshFlowScopeAndReportsUnavailableExpansion(bool ready) {
        IWikiContextSearch search = Substitute.For<IWikiContextSearch, IWikiFlowScopeSearch>();
        search.SearchAsync(Arg.Any<string>(), Arg.Any<int>(), Arg.Any<string>(), Arg.Any<string?>(),
            Arg.Any<IReadOnlyList<string>?>(), Arg.Any<CancellationToken>(), Arg.Any<string?>())
            .Returns(CreateSqlContext(ready: true, fresh: true));
        const string worker = "FoodDiary.JobManager/Services/StockReservationWorker.cs";
        ((IWikiFlowScopeSearch)search).ExpandFlowScopeAsync(Arg.Any<string>(), Arg.Any<IReadOnlyList<string>>(),
            Arg.Any<IReadOnlyList<string>>(), Arg.Any<bool>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new DevelopmentFlowScope(ready, [worker], [], ["endpoint"], Truncated: false,
                DurationMilliseconds: 1, UnavailableReason: ready ? null : "snapshot-mismatch"));

        DevelopmentContext result = await new WikiQueryService(_executor, _snapshots, contextSearch: search)
            .GetDevelopmentContextAsync("Investigate stock reservation", "Trace the stock reservation flow and tests", plannedPath: null, CancellationToken.None);

        Assert.NotNull(result.FlowScope);
        Assert.Equal(ready, result.FlowScope.Ready);
        Assert.Equal(!ready, result.PartialSuccess);
        if (ready) {
            Assert.Contains(worker, result.ExpandedScopePaths, StringComparer.Ordinal);
            await _executor.Received(1).ExecuteAsync("test-plan", Arg.Is<IReadOnlyList<string>>(args => args.Contains(worker)), CancellationToken.None);
        } else {
            Assert.DoesNotContain(worker, result.ExpandedScopePaths, StringComparer.Ordinal);
            Assert.Contains(result.ComponentErrors, error => string.Equals(error.Component, "flow-scope", StringComparison.Ordinal));
        }
        await _executor.DidNotReceive().ExecuteAsync("trace", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>());
    }
}
