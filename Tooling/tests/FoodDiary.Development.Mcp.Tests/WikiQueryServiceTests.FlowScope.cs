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
