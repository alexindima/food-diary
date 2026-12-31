using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Tests;

[ExcludeFromCodeCoverage]
public sealed class SqliteModuleContractReaderTests : IDisposable {
    private const string Symbol = "IRecentItemUsageRecorder";
    private const string Definition = "Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs";
    private const string Create = "Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs";
    private const string Update = "Modules/Meals/Application/Commands/UpdateMeal/UpdateMealCommandHandler.cs";
    private const string Test = "Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.cs";
    private const string Source = "{\n  \"consumerEdges\": []\n}\n";
    private readonly string _root = Path.Combine(Path.GetTempPath(), "fooddiary-contracts-" + Guid.NewGuid().ToString("N"));
    private readonly string _database;
    private readonly string _index;
    private readonly SqliteModuleContractReader _reader;

    public SqliteModuleContractReaderTests() {
        _reader = new SqliteModuleContractReader(_root);
        _database = Path.Combine(_root, ".artifacts", "llm-wiki", "code-graph", "code-graph.sqlite");
        _index = Path.Combine(_root, ".llm-wiki", "generated", "backend-contract-index.json");
        Directory.CreateDirectory(Path.GetDirectoryName(_database)!);
        Directory.CreateDirectory(Path.GetDirectoryName(_index)!);
        File.WriteAllText(_index, Source.Replace("\n", "\r\n", StringComparison.Ordinal));
        Execute("""
            CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT);
            INSERT INTO metadata VALUES ('change_set_fingerprint','current'), ('query_source:contracts',$value);
            CREATE TABLE module_contract_edges(symbol TEXT, declaration TEXT, consumer TEXT, is_test INTEGER, definition_count INTEGER);
            """, Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(Source))));
        AddEdge(Create);
        AddEdge(Update);
        AddEdge(Test, isTest: true);
        AddEdge("Modules/RecentItems/Infrastructure/ModuleRegistration.cs");
        AddEdge("Modules/Recipes/Application/UnrelatedHandler.cs", "IUnrelated", ["Modules/Other/Contracts/IUnrelated.cs"]);
    }

    [Theory]
    [InlineData("EnsureUserPremiumRoleCommand")]
    [InlineData("ReadAccountQuery")]
    public async Task ReadAsync_BroadSearchKeepsMessageCallerAndIndexedOwnerHandler(string symbol) {
        const string first = "Modules/Statistics/Application/GetDiaryStatisticsQueryHandler.cs";
        const string caller = "Modules/Billing/Application/Services/BillingAccessService.cs";
        string declaration = $"Modules/Users/Contracts/{symbol}.cs";
        string handler = $"Modules/Users/Application/Features/{symbol}Handler.cs";
        string test = $"Modules/Users/tests/{symbol}HandlerTests.cs";
        for (int i = 0; i < 7; i++) {
            string port = FormattableString.Invariant($"IProfile{i}");
            AddEdge(first, port, [$"Modules/Users/Contracts/{port}.cs"]);
        }
        AddEdge(caller, symbol, [declaration]);
        AddEdge($"Modules/Users/Infrastructure/{symbol}Handler.cs", symbol, [declaration]);
        AddEdge("Modules/Users/Application/UnrelatedHandler.cs", symbol, [declaration]);
        AddEdge(test, symbol + "Handler", [handler], isTest: true);

        ModuleContractScope incomplete = await _reader.ReadAsync([first, caller], "current", CancellationToken.None);
        Assert.DoesNotContain(incomplete.Links, link => string.Equals(link.Symbol, symbol, StringComparison.Ordinal));

        AddEdge(handler, symbol, [declaration]);
        ModuleContractScope result = await _reader.ReadAsync([first, caller], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links, l => string.Equals(l.Symbol, symbol, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(8, result.MatchingContracts),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.Equal([caller], link.ConsumerPaths),
            () => Assert.Equal(1, link.ConsumerCount),
            () => Assert.Equal([handler], link.OwnerReferencePaths),
            () => Assert.Equal([test], link.HandlerTestPaths),
            () => Assert.Empty(link.TestPaths));
    }

    [Fact]
    public async Task ReadAsync_RecognizesAccessContractsWithoutMatchingSimilarDirectories() {
        const string port = "Modules/Users/Access.Contracts/Common/ICurrentUserAccessService.cs";
        const string symbol = "ICurrentUserAccessService";
        const string caller = "Modules/Statistics/Application/GetDiaryStatisticsQueryHandler.cs";
        const string local = "Modules/Users/Application/GetUserQueryHandler.cs";
        AddEdge(caller, symbol, [port]);
        AddEdge(local, symbol, [port]);
        AddEdge(caller, "IUnrelatedAccess", ["Modules/Users/Access.ContractsExtra/IUnrelatedAccess.cs"]);
        foreach (string seed in new[] { caller, port }) {
            ModuleContractScope result = await _reader.ReadAsync([seed], "current", CancellationToken.None);
            ModuleContractLink link = Assert.Single(result.Links);
            Assert.Multiple(
                () => Assert.Equal("Users", link.OwnerModule),
                () => Assert.Equal(port, link.DeclarationPath),
                () => Assert.Equal([caller], link.ConsumerPaths),
                () => Assert.Equal([local], link.OwnerReferencePaths));
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ReadAsync_BroadSearchReservesADirectPortForALaterCaller(bool sharedCaller) {
        const string first = "Modules/Meals/Application/Services/MealStatisticsReader.cs";
        if (sharedCaller) { AddEdge(first); }
        for (int i = 0; i < 7; i++) {
            string port = FormattableString.Invariant($"ICatalogReader{i}");
            AddEdge(first, port, [$"Modules/Products/Contracts/{port}.cs"]);
        }

        ModuleContractScope result = await _reader.ReadAsync([first, Create], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(8, result.MatchingContracts),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.Equal("ICatalogReader0", result.Links[0].Symbol),
            () => Assert.Equal(Symbol, result.Links[1].Symbol),
            () => Assert.Equal(Create, result.Links[1].ConsumerPaths[sharedCaller ? 1 : 0]));
    }

    [Fact]
    public async Task ReadAsync_ExplicitlyListedCallerBeyondFourCanContributeWithoutWideningAnAnchor() {
        string[] sources = [.. Enumerable.Range(1, 13).Select(i =>
            FormattableString.Invariant($"Modules/Products/Application/GetProduct{i}QueryHandler.cs"))];
        string[] candidates = ["docs/README.md", Test, .. sources];
        AddEdge(sources[8]);
        string[] broad = WikiQueryService.SelectContractSeeds(candidates, [], broadSearch: true);
        string[] listed = WikiQueryService.SelectContractSeeds(candidates, [sources[8]], broadSearch: true);
        string[] anchored = WikiQueryService.SelectContractSeeds([sources[0]], sources, broadSearch: false);
        string[] overflow = WikiQueryService.SelectContractSeeds(candidates, sources, broadSearch: true);

        ModuleContractScope result = await _reader.ReadAsync(listed, "current", CancellationToken.None);
        ModuleContractScope bounded = await _reader.ReadAsync(overflow, "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(sources[..4], broad),
            () => Assert.Equal([.. broad, sources[8]], listed),
            () => Assert.Equal([sources[0]], anchored),
            () => Assert.Equal(sources[8], Assert.Single(result.Links).ConsumerPaths[0]),
            () => Assert.False(result.Truncated),
            () => Assert.Null(result.TruncationReasons),
            () => Assert.True(bounded.Truncated),
            () => Assert.Equal(["seeds"], bounded.TruncationReasons),
            () => Assert.Null(bounded.AdditionalContractSymbols));
    }

    [Fact]
    public async Task ReadAsync_SharedFirstPortDoesNotCrowdOutALaterCallersOwnLink() {
        const string first = "Modules/Statistics/Application/GetStatisticsSummaryQueryHandler.cs";
        const string second = "Modules/Notifications/Application/GetNotificationsQueryHandler.cs";
        const string shared = "IAccountReader";
        const string other = "Modules/Other/Application/Lookup.cs";
        AddEdge(first, shared, ["Modules/Identity/Contracts/IAccountReader.cs"]);
        AddEdge(second, shared, ["Modules/Identity/Contracts/IAccountReader.cs"]);
        for (int i = 0; i < 12; i++) {
            string symbol = FormattableString.Invariant($"IActivityReader{i:D2}");
            string declaration = $"Modules/Activity/Contracts/{symbol}.cs";
            AddEdge(first, symbol, [declaration]);
            AddEdge(other, symbol, [declaration]);
        }
        AddEdge(second, "IOutboxReader", ["Modules/Delivery/Contracts/IOutboxReader.cs"]);

        ModuleContractScope result = await _reader.ReadAsync([first, second], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(14, result.MatchingContracts),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.Equal(shared, result.Links[0].Symbol),
            () => Assert.Equal("IOutboxReader", result.Links[1].Symbol),
            () => Assert.Equal([second], result.Links[1].ConsumerPaths),
            () => Assert.Equal(["IActivityReader04", "IActivityReader05", "IActivityReader06", "IActivityReader07",
                "IActivityReader08", "IActivityReader09"], result.AdditionalContractSymbols),
            () => Assert.Null(result.CompactOmittedLinks));
    }

    [Fact]
    public async Task ReadAsync_LaterCallerKeepsItsSpecificOperationBeforeAnIncidentalHighFanOutPort() {
        const string first = "Modules/Products/Application/GetProductsQueryHandler.cs";
        const string second = "Modules/Statistics/Application/GetStatisticsSummaryQueryHandler.cs";
        const string shared = "ICurrentUserAccessService";
        const string access = "Modules/Users/Access.Contracts/ICurrentUserAccessService.cs";
        const string specific = "ReadHydrationTimeBandsQuery";
        const string query = "Modules/Hydration/Contracts/ReadHydrationTimeBandsQuery.cs";
        AddEdge(first, shared, [access]);
        AddEdge(second, shared, [access]);
        AddEdge(second, specific, [query]);
        AddEdge("Modules/Hydration/Application/ReadHydrationTimeBandsQueryHandler.cs", specific, [query]);
        for (int i = 0; i < 6; i++) {
            string symbol = FormattableString.Invariant($"IProductReader{i}");
            AddEdge(first, symbol, [$"Modules/Catalog/Contracts/{symbol}.cs"]);
            AddEdge(FormattableString.Invariant($"Modules/Other{i}/Application/Reader.cs"), shared, [access]);
        }

        ModuleContractScope broad = await _reader.ReadAsync([first, second], "current", CancellationToken.None);
        var named = new SqliteModuleContractReader(_root, queryTerms: ["icurrentuseraccessservice"]);
        ModuleContractScope requested = await named.ReadAsync([first, second], "current", CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(6, broad.Links.Count),
            () => Assert.Equal(8, broad.MatchingContracts),
            () => Assert.Equal(specific, broad.Links[1].Symbol),
            () => Assert.Equal([second], broad.Links[1].ConsumerPaths),
            () => Assert.Contains(shared, broad.AdditionalContractSymbols!, StringComparer.Ordinal),
            () => Assert.Equal(["links"], broad.TruncationReasons),
            () => Assert.Equal(shared, requested.Links[0].Symbol),
            () => Assert.Equal(["consumers", "links"], requested.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_RequestedOwnerKeepsItsOperationAmongManyCallsFromOneSource() {
        const string caller = "Modules/Statistics/Application/GetStatisticsSummaryQueryHandler.cs";
        const string symbol = "ReadHydrationTimeBandsQuery";
        const string declaration = "Modules/Hydration/Contracts/ReadHydrationTimeBandsQuery.cs";
        AddEdge(caller, symbol, [declaration]);
        AddEdge("Modules/Hydration/Application/ReadHydrationTimeBandsQueryHandler.cs", symbol, [declaration]);
        for (int i = 0; i < 7; i++) {
            string port = FormattableString.Invariant($"IActivityReader{i}");
            AddEdge(caller, port, [$"Modules/Activity/Contracts/{port}.cs"]);
        }

        var reader = new SqliteModuleContractReader(_root, queryTerms: ["hydration"]);
        ModuleContractScope result = await reader.ReadAsync([caller], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(8, result.MatchingContracts),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.Equal(symbol, result.Links[0].Symbol),
            () => Assert.Equal(["links"], result.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_LaterOwnerHandlerKeepsItsPortWithForeignConsumers() {
        const string first = "Modules/Statistics/Application/GetStatisticsSummaryQueryHandler.cs";
        const string owner = "Modules/RecentItems/Application/GetRecentItemsQueryHandler.cs";
        for (int i = 0; i < 7; i++) {
            string symbol = FormattableString.Invariant($"IAccessReader{i}");
            AddEdge(first, symbol, [$"Modules/Identity/Contracts/{symbol}.cs"]);
        }
        AddEdge(owner);

        ModuleContractScope result = await _reader.ReadAsync([first, owner], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links, l => string.Equals(l.Symbol, Symbol, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal([owner], link.OwnerReferencePaths),
            () => Assert.Equal([Create, Update], link.ConsumerPaths));
    }

    [Fact]
    public async Task ReadAsync_SamplesDistinctCallersAcrossPortsBeforeRegistrationFiles() {
        const string second = "ISecond";
        const string port = "Modules/Products/Contracts/ISecond.cs";
        foreach (string name in new[] { "ARegistration", "B", "C", "D", "E", "F", "G" }) {
            string path = $"Modules/Meals/Application/{name}.cs";
            AddEdge(path);
            AddEdge(path, second, [port]);
        }
        AddEdge(Create, second, [port]);

        ModuleContractScope result = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.True(result.Truncated);
        Assert.Equal(2, result.Links.Count);
        Assert.All(result.Links, link => {
            Assert.Equal(4, link.ConsumerPaths.Count);
            Assert.Equal(Create, link.ConsumerPaths[0]);
            Assert.DoesNotContain(link.ConsumerPaths, p => p.EndsWith("Registration.cs", StringComparison.Ordinal));
        });
        Assert.Equal(7, result.Links.SelectMany(link => link.ConsumerPaths).Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public async Task ReadAsync_BroadSearchKeepsDirectPortsWhenEarlierSeedsUseManyValueTypes() {
        const string first = "Modules/Meals/Application/Services/MealStatisticsReader.cs";
        for (int i = 0; i < 7; i++) {
            string valueType = FormattableString.Invariant($"CatalogItem{i}");
            AddEdge(first, valueType, [$"Modules/Products/Contracts/{valueType}.cs"]);
        }

        ModuleContractScope result = await _reader.ReadAsync([first, Create], "current", CancellationToken.None);
        Assert.True(result.Truncated);
        Assert.Equal(6, result.Links.Count);
        Assert.Contains(result.Links, link => string.Equals(link.Symbol, Symbol, StringComparison.Ordinal) &&
            link.ConsumerPaths.Contains(Create, StringComparer.Ordinal));

        AddSeedPathIndexes();
        var anchored = new SqliteModuleContractReader(_root, first);
        ModuleContractScope exact = await anchored.ReadAsync([first, Create], "current", CancellationToken.None);
        Assert.True(exact.Ready, exact.UnavailableReason);
        Assert.DoesNotContain(exact.Links, link => string.Equals(link.Symbol, Symbol, StringComparison.Ordinal));
    }

    [Fact]
    public async Task ReadAsync_PlannedCallerRetainsItsOperationBeforeDownstreamFlowDeclarations() {
        string[] declarations = [.. Enumerable.Range(1, 6).Select(i =>
            FormattableString.Invariant($"Modules/Other/Contracts/IDownstreamReader{i}.cs"))];
        foreach (string declaration in declarations) {
            AddEdge("Modules/Catalog/Application/Reader.cs", Path.GetFileNameWithoutExtension(declaration), [declaration]);
        }
        AddSeedPathIndexes();
        var anchored = new SqliteModuleContractReader(_root, Create);
        ModuleContractScope result = await anchored.ReadAsync([Create, .. declarations], "current", CancellationToken.None);
        Assert.True(result.Ready, result.UnavailableReason);
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.Equal(Symbol, result.Links[0].Symbol),
            () => Assert.Equal(Create, result.Links[0].ConsumerPaths[0]),
            () => Assert.Equal(["IDownstreamReader6"], result.AdditionalContractSymbols));
    }

    [Theory]
    [InlineData(Create)]
    [InlineData(Definition)]
    public async Task ReadAsync_FromEndpointOfContractEdge_ReportsForeignProductionConsumersAndTests(string seed) {
        ModuleContractScope result = await _reader.ReadAsync([seed.Replace('/', '\\')], "current", CancellationToken.None);
        Assert.True(result.Ready, result.UnavailableReason);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal("RecentItems", link.OwnerModule),
            () => Assert.Equal(Symbol, link.Symbol),
            () => Assert.Equal(Definition, link.DeclarationPath),
            () => Assert.Equal([Create, Update], link.ConsumerPaths),
            () => Assert.Equal([Test], link.TestPaths),
            () => Assert.False(result.Truncated),
            () => Assert.Equal(0, result.AmbiguousContracts));
    }

    [Fact]
    public async Task ReadAsync_NamedImplementationSurvivesNoisyEarlierCandidatesWithoutListingItsOwnerAsAConsumer() {
        const string implementation = "Modules/RecentItems/Infrastructure/PostCommitRecentItemUsageRecorder.cs";
        const string crowded = "Modules/Catalog/Application/Overview.cs";
        AddEdge(implementation);
        for (int i = 0; i < 8; i++) {
            string name = FormattableString.Invariant($"Model{i}");
            AddEdge(crowded, name, [$"Modules/Other/Contracts/{name}.cs"]);
        }
        ModuleContractScope scope = await _reader.ReadAsync([crowded, implementation], "current", CancellationToken.None);
        Assert.True(scope.Truncated);
        Assert.Equal(Symbol, scope.Links[0].Symbol);
        Assert.Equal([Create, Update], scope.Links[0].ConsumerPaths);
    }

    private void AddSeedPathIndexes() =>
        Execute("""
            CREATE TABLE query_documents(category TEXT, path TEXT);
            CREATE TABLE compiled_index_records(index_name TEXT, record_kind TEXT, path TEXT);
            INSERT INTO query_documents SELECT 'contracts', consumer FROM module_contract_edges;
            INSERT INTO compiled_index_records SELECT 'csharp-symbols', 'symbol', declaration FROM module_contract_edges;
            """, "");

    [Fact]
    public async Task ReadAsync_PreservesIndexedCasingForExplicitWindowsPathsOnly() {
        AddSeedPathIndexes();
        foreach (string path in new[] { Definition.ToLowerInvariant(), Update.ToUpperInvariant() }) {
            SqliteModuleContractReader explicitReader = new(_root, path);
            ModuleContractScope result = await explicitReader.ReadAsync([path], "current", CancellationToken.None);
            Assert.True(result.Ready, result.UnavailableReason);
            if (OperatingSystem.IsWindows()) {
                ModuleContractLink link = Assert.Single(result.Links);
                Assert.Equal(Definition, link.DeclarationPath);
                if (path.Equals(Update, StringComparison.OrdinalIgnoreCase)) {
                    Assert.Equal(Update, link.ConsumerPaths[0]);
                }
            } else {
                Assert.Empty(result.Links);
            }
            ModuleContractScope automatic = await _reader.ReadAsync([path], "current", CancellationToken.None);
            Assert.Empty(automatic.Links);
        }
    }

    [Fact]
    public async Task ReadAsync_UsesExactPathsAndExcludesOwnerOnlySeeds() {
        ModuleContractScope result = await _reader.ReadAsync(
            ["Modules/RecentItems/Infrastructure/ModuleRegistration.cs", "Modules/Meals/Application/CreateMealCommandHandler.cs"],
            "current", CancellationToken.None);
        Assert.True(result.Ready, result.UnavailableReason);
        Assert.Empty(result.Links);
    }

    [Fact]
    public async Task ReadAsync_OmitsAmbiguousDefinitionsAndOwnerLocalContracts() {
        AddEdge(Create, "IOverlap", ["Modules/Other/Contracts/IOverlap.cs", "Modules/RecentItems/Contracts/IOverlap.cs"]);
        AddEdge(Create, "IMealRepository", ["Modules/Meals/Application.Abstractions/IMealRepository.cs"]);
        AddEdge(Create, "ICommand", ["Shared/FoodDiary.Application.Contracts/ICommand.cs"]);
        ModuleContractScope result = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Equal(Symbol, link.Symbol);
        Assert.Equal(1, result.AmbiguousContracts);
    }

    [Fact]
    public async Task ReadAsync_HighFanOutRetainsTheExactConsumerAndMarksTruncation() {
        for (int i = 0; i < 12; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Another/Application/Action{i}.cs"));
            AddEdge(FormattableString.Invariant($"Modules/Another/tests/ActionTests{i}.cs"), isTest: true);
        }
        ModuleContractScope result = await _reader.ReadAsync([Update], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(4, link.ConsumerPaths.Count),
            () => Assert.Equal(14, link.ConsumerCount),
            () => Assert.Equal(2, link.ConsumerAreaCount),
            () => Assert.Equal(13, link.TestCount),
            () => Assert.Equal(["consumers", "tests"], result.TruncationReasons),
            () => Assert.Equal(Update, link.ConsumerPaths[0]),
            () => Assert.Equal(2, link.TestPaths.Count),
            () => Assert.Contains(Test, link.TestPaths, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("FoodDiary.JobManager/Services/Worker.cs")]
    [InlineData("FoodDiary.ReadModel.Composition/RecentItemsAdapter.cs")]
    [InlineData("FoodDiary.Web.Api/Program.cs")]
    [InlineData("FoodDiary.Initializer/Services/Seeder.cs")]
    public async Task ReadAsync_RecognizesExternalConsumersAndSamplesDistinctAreas(string external) {
        for (int i = 0; i < 6; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Another/Application/A{i}.cs"));
        }
        AddEdge(external);
        AddEdge("FoodDiary.Infrastructure/Migrations/Read.cs");
        AddEdge("FoodDiary.Development.Mcp/Wiki/Routing.cs");
        AddEdge("Modules/Another/tests/Fake.cs");
        AddEdge("Modules/Another/../Invalid.cs");

        ModuleContractScope result = await _reader.ReadAsync([external], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal(external, link.ConsumerPaths[0]),
            () => Assert.Contains(Create, link.ConsumerPaths, StringComparer.Ordinal),
            () => Assert.Equal(9, link.ConsumerCount),
            () => Assert.Equal(3, link.ConsumerAreaCount),
            () => Assert.Equal([external.Split('/')[0], "Another", "Meals"], link.ConsumerAreas),
            () => Assert.True(result.Truncated));
    }

    [Fact]
    public async Task ReadAsync_ReportsSharedPolicyFromDeclarationOrForeignConsumer() {
        const string policy = "Shared/FoodDiary.Application.Contracts/Common/Abstractions/Messaging/IReplayableCommand.cs";
        const string command = "Modules/Products/Application/Commands/CreateProduct/CreateProductCommand.cs";
        const string runtime = "Shared/FoodDiary.Application.Runtime/Common/Behaviors/CommandTransactionBehavior.cs";
        const string controller = "FoodDiary.Presentation.Api/Controllers/BaseApiController.cs";
        foreach (string consumer in new[] { command, runtime, controller }) {
            AddEdge(consumer, "IReplayableCommand", [policy]);
        }
        foreach (string seed in new[] { policy, command, runtime, controller }) {
            ModuleContractScope result = await _reader.ReadAsync([seed], "current", CancellationToken.None);
            ModuleContractLink link = Assert.Single(result.Links);
            Assert.Multiple(
                () => Assert.Equal("Shared", link.OwnerModule),
                () => Assert.Equal(policy, link.DeclarationPath),
                () => Assert.Equal(3, link.ConsumerCount),
                () => Assert.Contains(command, link.ConsumerPaths, StringComparer.Ordinal));
        }
    }

    [Fact]
    public async Task ReadAsync_KeepsHandlerTestEvidenceSeparateFromDirectReferences() {
        const string handlerTest = "Modules/Meals/tests/MealsFeatureTests.CreateCommandTests.cs";
        AddEdge(handlerTest, "CreateMealCommandHandler", [Create], isTest: true);
        AddEdge(Test, "CreateMealCommandHandler", [Create], isTest: true);
        AddEdge("Modules/Other/tests/Unrelated.cs", "UnrelatedHandler", ["Modules/Other/Application/UnrelatedHandler.cs"], isTest: true);
        AddEdge("Modules/Other/tests/Ambiguous.cs", "UpdateMealCommandHandler", [Update, "Modules/Other/Application/UpdateMealCommandHandler.cs"], isTest: true);
        AddEdge("Modules/Other/tests/Other.cs", "OtherType", [Create], isTest: true);

        ModuleContractScope result = await _reader.ReadAsync([Definition], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal([Test], link.TestPaths),
            () => Assert.Equal([handlerTest], link.HandlerTestPaths),
            () => Assert.Equal(1, link.HandlerTestCount),
            () => Assert.False(result.Truncated));
    }

    [Fact]
    public async Task ReadAsync_CountsHandlerTestsEvenWhenTheirCallerIsOutsideTheSample() {
        for (int i = 0; i < 6; i++) {
            string handler = FormattableString.Invariant($"Modules/Meals/Application/Z{i}Handler.cs");
            AddEdge(handler);
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Z{i}Tests.cs"),
                FormattableString.Invariant($"Z{i}Handler"), [handler], isTest: true);
        }
        ModuleContractScope result = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Equal(4, link.ConsumerPaths.Count);
        Assert.Equal(6, link.HandlerTestCount);
        Assert.Equal(2, link.HandlerTestPaths!.Count);
        Assert.Equal(["consumers", "handler-tests"], result.TruncationReasons);
    }

    [Fact]
    public async Task ReadAsync_NamedConsumerBeyondFourSeedPathsKeepsASlotAfterTheAnchor() {
        string[] earlier = [.. Enumerable.Range(1, 3).Select(i =>
            FormattableString.Invariant($"Modules/Other{i}/Application/Reader.cs"))];
        foreach (string path in earlier) { AddEdge(path); }
        var reader = new SqliteModuleContractReader(_root, queryTerms: ["updatemealcommandhandler", "reader"]);

        ModuleContractScope scope = await reader.ReadAsync([Create, .. earlier, Update], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        Assert.Multiple(
            () => Assert.Equal(5, link.ConsumerCount),
            () => Assert.Equal([Create, Update, earlier[0], earlier[1]], link.ConsumerPaths),
            () => Assert.Equal(["consumers"], scope.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_NamedCallerAndRequestedModuleKeepTheirOwnTestsAcrossAreaBoundaries() {
        const string port = "ICurrentUserAccessService";
        const string declaration = "Modules/Users/Access.Contracts/Common/ICurrentUserAccessService.cs";
        const string seed = "Modules/Hydration/Application/CreateHydrationEntryCommandHandler.cs";
        const string hydration = "Modules/Hydration/Application/GetHydrationEntriesQueryHandler.cs";
        const string hydrationTest = "Modules/Hydration/tests/HydrationFeatureTests.cs";
        const string dashboard = "Modules/Dashboard/Application/GetDietologistClientDashboardQueryHandler.cs";
        const string dashboardTest = "Modules/Dietologist/tests/DietologistFeatureTests.DashboardAccess.cs";
        foreach (string caller in new[] { seed, hydration, dashboard, "Modules/Dashboard/Application/Common/IDashboardUserContextService.cs" }) {
            AddEdge(caller, port, [declaration]);
        }
        AddEdge("Modules/Hydration/tests/CreateHydrationFromOperationTests.cs", port, [declaration], isTest: true);
        AddEdge(hydrationTest, port, [declaration], isTest: true);
        AddEdge(hydrationTest, "GetHydrationEntriesQueryHandler", [hydration], isTest: true);
        AddEdge(dashboardTest, "GetDietologistClientDashboardQueryHandler", [dashboard], isTest: true);
        for (int i = 0; i < 9; i++) {
            string module = FormattableString.Invariant($"Modules/Another{i}");
            string handler = FormattableString.Invariant($"GetAnother{i}QueryHandler");
            string path = $"{module}/Application/{handler}.cs";
            AddEdge(path, port, [declaration]);
            AddEdge($"{module}/tests/AccessTests.cs", port, [declaration], isTest: true);
            AddEdge($"{module}/tests/HandlerTests.cs", handler, [path], isTest: true);
        }

        var reader = new SqliteModuleContractReader(_root, queryTerms: ["gethydrationentriesqueryhandler", "dashboard"]);
        ModuleContractScope result = await reader.ReadAsync([seed], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal(13, link.ConsumerCount),
            () => Assert.Equal(11, link.ConsumerAreaCount),
            () => Assert.Equal(4, link.ConsumerPaths.Count),
            () => Assert.Equal([seed, hydration, dashboard], link.ConsumerPaths.Take(3), StringComparer.Ordinal),
            () => Assert.Equal(11, link.TestCount),
            () => Assert.Equal(2, link.TestPaths.Count),
            () => Assert.Equal(hydrationTest, link.TestPaths[0]),
            () => Assert.Equal(10, link.HandlerTestCount),
            () => Assert.Equal(2, link.HandlerTestPaths!.Count),
            () => Assert.Equal(dashboardTest, link.HandlerTestPaths![0]),
            () => Assert.Equal(["consumers", "handler-tests", "tests"], result.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_MessageTestSamplesCoverCallerAndOwnerWithoutMergingTheirCounts() {
        const string query = "ReadUsageQuery";
        const string definition = "Modules/RecentItems/Contracts/ReadUsageQuery.cs";
        string[] handlers = ["GetProductsQueryHandler", "GetMealsQueryHandler", "ReadUsageQueryHandler"];
        string[] modules = ["Products", "Meals", "RecentItems"];
        string[] paths = [.. handlers.Select((handler, i) => $"Modules/{modules[i]}/Application/{handler}.cs")];
        for (int i = 0; i < handlers.Length; i++) {
            AddEdge(paths[i], query, [definition]);
            AddEdge($"Modules/{modules[i]}/tests/Direct.cs", query, [definition], isTest: true);
            AddEdge($"Modules/{modules[i]}/tests/Handler.cs", handlers[i], [paths[i]], isTest: true);
        }

        ModuleContractScope result = await _reader.ReadAsync([paths[0]], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal(["Products", "Meals"], link.ConsumerAreas),
            () => Assert.Equal([paths[2]], link.OwnerReferencePaths),
            () => Assert.Equal(3, link.TestCount),
            () => Assert.Equal(3, link.HandlerTestCount),
            () => Assert.Equal(["Modules/Products/tests/Direct.cs", "Modules/RecentItems/tests/Direct.cs"], link.TestPaths),
            () => Assert.Equal(["Modules/Products/tests/Handler.cs", "Modules/RecentItems/tests/Handler.cs"], link.HandlerTestPaths),
            () => Assert.Equal(["handler-tests", "tests"], result.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_TestSampleSpansConsumerModulesAndKeepsToolingBehindLocalEvidence() {
        const string recipeTest = "Modules/Recipes/tests/RecipeFeatureTests.cs";
        AddEdge("Modules/Recipes/Application/RecordUsage.cs");
        AddEdge("Modules/Meals/tests/AnotherTest.cs", isTest: true);
        AddEdge(recipeTest, isTest: true);
        AddEdge("Tooling/tests/Architecture.cs", isTest: true);

        ModuleContractScope scope = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        Assert.Multiple(
            () => Assert.True(scope.Truncated),
            () => Assert.Equal(4, link.TestCount),
            () => Assert.Equal(["Modules/Meals/tests/AnotherTest.cs", recipeTest], link.TestPaths));
    }

    [Fact]
    public async Task ReadAsync_ModelUsedByAnOwnerServiceRetainsItsExternalCallerAndRelevantSuite() {
        const string service = "Modules/OpenFoodFacts/Infrastructure/Providers/Services/OpenFoodFactsService.cs";
        const string handler = "Modules/OpenFoodFacts/Application/Queries/SearchByBarcode/SearchByBarcodeQueryHandler.cs";
        const string external = "Modules/Products/Application/SearchSuggestions/OpenFoodFactsProductSearchSuggestionProvider.cs";
        const string model = "OpenFoodFactsProductModel";
        const string declaration = "Modules/OpenFoodFacts/Contracts/Models/OpenFoodFactsProductModel.cs";
        const string suite = "Modules/OpenFoodFacts/tests/Infrastructure/Services/OpenFoodFactsServiceTests.cs";
        const string callerSuite = "Modules/Products/tests/Application/ProductSearchSuggestionTests.cs";
        foreach (string path in new[] { service, handler, external }) { AddEdge(path, model, [declaration]); }
        AddEdge(service, "CacheEntry", ["Modules/OpenFoodFacts/Contracts/Models/CacheEntry.cs"]);
        AddEdge(service, "PrivateModel", ["Modules/OpenFoodFacts/Infrastructure/Contracts/Models/PrivateModel.cs"]);
        AddEdge(external, "PrivateModel", ["Modules/OpenFoodFacts/Infrastructure/Contracts/Models/PrivateModel.cs"]);
        AddEdge(callerSuite, model, [declaration], isTest: true);
        AddEdge("Modules/OpenFoodFacts/tests/Application/OpenFoodFactsFeatureTests.cs", model, [declaration], isTest: true);
        AddEdge("Modules/OpenFoodFacts/tests/Infrastructure/Integrations/OpenFoodFactsExternalFoodServiceTests.cs",
            model, [declaration], isTest: true);
        AddEdge(suite, model, [declaration], isTest: true);
        var reader = new SqliteModuleContractReader(_root, queryTerms: ["openfoodfactsservice", "tests"], requestsTests: true);
        ModuleContractScope scope = await reader.ReadAsync([Create, service], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links, row => string.Equals(row.Symbol, model, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Equal(2, scope.MatchingContracts),
            () => Assert.Equal([service, handler], link.OwnerReferencePaths),
            () => Assert.Equal([external], link.ConsumerPaths),
            () => Assert.Equal([suite, callerSuite], link.TestPaths),
            () => Assert.Equal(4, link.TestCount),
            () => Assert.Equal(["tests"], scope.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_NamedModelKeepsOwnerEvidenceAndTheRequestedIntegrationSuiteWithinTheBroadLimit() {
        const string repository = "Modules/Meals/Infrastructure/Persistence/Meals/MealRepository.cs";
        const string projection = "MealProjectionReadModel";
        const string declaration = "Modules/Meals/Contracts/Models/MealProjectionReadModel.cs";
        const string caller = "Modules/Export/Application/Queries/ExportDiary/ExportDiaryQueryHandler.cs";
        const string suite = "Modules/Meals/tests/Infrastructure/MealDaySummaryIntegrationTests.cs";
        const string exportSuite = "Modules/Export/tests/ExportFeatureTests.cs";
        AddEdge(repository, projection, [declaration]);
        AddEdge(caller, projection, [declaration]);
        AddEdge(exportSuite, projection, [declaration], isTest: true);
        AddEdge("Modules/Meals/tests/Application/MealsFeatureTests.cs", projection, [declaration], isTest: true);
        AddEdge("Modules/Meals/tests/Infrastructure/MealDaySummaryArchiveIntegrationTests.cs", projection, [declaration], isTest: true);
        AddEdge(suite, projection, [declaration], isTest: true);
        for (int i = 0; i < 7; i++) {
            string port = FormattableString.Invariant($"IReader{i}");
            AddEdge(repository, port, [$"Modules/Products/Contracts/{port}.cs"]);
        }
        var reader = new SqliteModuleContractReader(_root, queryTerms: ["mealprojectionreadmodel", "meal", "day", "summary", "tests"],
            requestsTests: true);
        ModuleContractScope scope = await reader.ReadAsync([repository], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links, row => string.Equals(row.Symbol, projection, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Equal(8, scope.MatchingContracts),
            () => Assert.Equal(6, scope.Links.Count),
            () => Assert.Equal([repository], link.OwnerReferencePaths),
            () => Assert.Equal([suite, exportSuite], link.TestPaths),
            () => Assert.Equal(4, link.TestCount),
            () => Assert.Equal(["links", "tests"], scope.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_NamedOperationKeepsFocusedTestsAcrossCallersAndPrioritizesNamedIntegrationSuite() {
        const string suite = "Platform/tests/Infrastructure/SharedRecencyContextCompositionIntegrationTests.cs";
        AddEdge(suite, isTest: true);
        for (int index = 0; index < 10; index++) {
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Meal{index}Tests.cs"), isTest: true);
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Caller{index}Tests.cs"),
                "CreateMealCommandHandler", [Create], isTest: true);
        }
        string[] terms = [Symbol, "sharedrecencycontextcompositionintegrationtests", "createmealcommandhandler"];
        var reader = new SqliteModuleContractReader(_root, queryTerms: terms, requestsTests: true);
        ModuleContractScope result = await reader.ReadAsync([Create, Update], "current", CancellationToken.None);
        ModuleContractLink port = Assert.Single(result.Links);
        var broad = new SqliteModuleContractReader(_root, queryTerms: terms);
        ModuleContractLink ordinary = Assert.Single((await broad.ReadAsync([Create, Update], "current", CancellationToken.None)).Links);
        Assert.Multiple(
            () => Assert.Equal(12, port.TestCount),
            () => Assert.Equal(8, port.TestPaths.Count),
            () => Assert.Equal(suite, port.TestPaths[0]),
            () => Assert.Equal(2, port.HandlerTestPaths!.Count),
            () => Assert.Equal(["handler-tests", "tests"], result.TruncationReasons),
            () => Assert.Equal(2, ordinary.TestPaths.Count),
            () => Assert.Equal(suite, ordinary.TestPaths[0]));
    }

    [Fact]
    public async Task ReadAsync_MultipleNamedContractsKeepTheBroadTestBudget() {
        const string other = "IProductReader";
        const string path = "Modules/Products/Contracts/IProductReader.cs";
        AddEdge(Create, other, [path]);
        foreach (string test in new[] { Test, "Modules/Meals/tests/A.cs", "Modules/Meals/tests/B.cs" }) {
            AddEdge(test, isTest: true);
            AddEdge(test, other, [path], isTest: true);
        }
        var reader = new SqliteModuleContractReader(_root, queryTerms: [Symbol, other], requestsTests: true);
        ModuleContractScope result = await reader.ReadAsync([Create, Update], "current", CancellationToken.None);

        Assert.Equal(2, result.Links.Count);
        Assert.All(result.Links, link => Assert.Equal(2, link.TestPaths.Count));
    }

    [Fact]
    public async Task ReadAsync_FocusedPortKeepsLessFrequentConsumerTestsInsideTheEightPathLimit() {
        const string recipeTest = "Modules/Recipes/tests/RecipeFeatureTests.cs";
        AddEdge("Modules/Recipes/Application/RecordUsage.cs");
        AddEdge(recipeTest, isTest: true);
        for (int i = 0; i < 9; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Test{i}.cs"), isTest: true);
        }

        ModuleContractScope scope = await _reader.ReadAsync([Definition], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        Assert.Multiple(
            () => Assert.True(scope.Truncated),
            () => Assert.Equal(11, link.TestCount),
            () => Assert.Equal(8, link.TestPaths.Count),
            () => Assert.Contains(recipeTest, link.TestPaths, StringComparer.Ordinal));
    }

    [Fact]
    public async Task ReadAsync_SampledLinksKeepDifferentEvidenceUnlessOnlySharedTestsExist() {
        const string second = "IRecentFoodRecorder";
        const string declaration = "Modules/RecentItems/Contracts/IRecentFoodRecorder.cs";
        AddEdge(Create, second, [declaration]);
        foreach (string test in new[] { Test, "Modules/Meals/tests/A.cs", "Modules/Meals/tests/B.cs", "Modules/Meals/tests/C.cs" }) {
            AddEdge(test, isTest: true);
            AddEdge(test, second, [declaration], isTest: true);
        }
        AddEdge("Modules/Meals/tests/Handler.cs", "CreateMealCommandHandler", [Create], isTest: true);

        ModuleContractScope scope = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.True(scope.Truncated),
            () => Assert.Equal(2, scope.Links.Count),
            () => Assert.Equal(4, scope.Links.SelectMany(link => link.TestPaths).Distinct(StringComparer.Ordinal).Count()),
            () => Assert.All(scope.Links, link => {
                Assert.Equal(4, link.TestCount);
                Assert.Equal(2, link.TestPaths.Count);
                Assert.Equal(["Modules/Meals/tests/Handler.cs"], link.HandlerTestPaths);
            }));
    }

    [Fact]
    public async Task ReadAsync_KeepsTestsOfTheSeedHandlerInBothDirectAndIndirectSamples() {
        const string direct = "Modules/Meals/tests/ZDirectTest.cs";
        const string indirect = "Modules/Meals/tests/ZIndirectTest.cs";
        AddEdge(direct, isTest: true);
        AddEdge("Modules/Meals/tests/B.cs", isTest: true);
        AddEdge(direct, "CreateMealCommandHandler", [Create], isTest: true);
        AddEdge(indirect, "CreateMealCommandHandler", [Create], isTest: true);
        foreach (string path in new[] { indirect, "Modules/Meals/tests/C.cs", "Modules/Meals/tests/D.cs" }) {
            AddEdge(path, "UpdateMealCommandHandler", [Update], isTest: true);
        }

        ModuleContractScope scope = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        Assert.Multiple(
            () => Assert.True(scope.Truncated),
            () => Assert.Equal(3, link.TestCount),
            () => Assert.Equal(3, link.HandlerTestCount),
            () => Assert.Equal(direct, link.TestPaths[0]),
            () => Assert.Equal(indirect, link.HandlerTestPaths![0]),
            () => Assert.DoesNotContain(direct, link.HandlerTestPaths!, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData(3, 7, 3, 7, false)]
    [InlineData(1, 9, 1, 8, true)]
    [InlineData(9, 3, 8, 2, true)]
    public async Task ReadAsync_FocusedPortSharesTestSlotsWithoutExceedingEitherLimit(
        int direct, int indirect, int expectedDirect, int expectedIndirect, bool truncated) {
        for (int i = 1; i < direct; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Direct{i}.cs"), isTest: true);
        }
        for (int i = 0; i < indirect; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Handler{i}.cs"),
                "CreateMealCommandHandler", [Create], isTest: true);
        }
        ModuleContractScope result = await _reader.ReadAsync([Definition], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal(truncated, result.Truncated),
            () => Assert.Equal(direct, link.TestCount),
            () => Assert.Equal(indirect, link.HandlerTestCount),
            () => Assert.Equal(expectedDirect, link.TestPaths.Count),
            () => Assert.Equal(expectedIndirect, link.HandlerTestPaths!.Count));
    }

    [Fact]
    public async Task ReadAsync_FocusedCommandCanShowTestsUsingVacantPortSlots() {
        const string symbol = "ReadRecentUsageQuery";
        const string query = "Modules/RecentItems/Contracts/ReadRecentUsageQuery.cs";
        AddEdge(Create, symbol, [query]);
        for (int i = 0; i < 5; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/Query{i}.cs"), symbol, [query], isTest: true);
        }
        ModuleContractScope focused = await _reader.ReadAsync([query], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(focused.Links);
        ModuleContractScope broad = await _reader.ReadAsync([query, Definition], "current", CancellationToken.None);
        ModuleContractLink sampled = Assert.Single(broad.Links, l => string.Equals(l.Symbol, symbol, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.False(focused.Truncated),
            () => Assert.Equal(5, link.TestPaths.Count),
            () => Assert.True(broad.Truncated),
            () => Assert.Equal(2, sampled.TestPaths.Count),
            () => Assert.Equal(link.TestCount, sampled.TestCount));
    }

    [Fact]
    public async Task ReadAsync_PortDeclarationShowsOwnerCallersAndTheirTestsSeparatelyFromForeignConsumers() {
        const string port = "Modules/Meals/Contracts/Common/IMealAchievementEvaluationRequest.cs";
        const string foreign = "Modules/Gamification/Infrastructure/Persistence/AchievementEvaluationOutbox.cs";
        const string service = "Modules/Meals/Application/Services/MealDateChange.cs";
        const string transfer = "Modules/Meals/Infrastructure/Persistence/MealsDiaryContentTransfer.cs";
        const string handlerTest = "Modules/Meals/tests/MealUpdateHandlerTests.cs";
        const string symbol = "IMealAchievementEvaluationRequest";
        foreach (string reference in new[] { Create, Update, service, transfer, foreign }) {
            AddEdge(reference, symbol, [port]);
        }
        AddEdge(handlerTest, "UpdateMealCommandHandler", [Update], isTest: true);
        for (int i = 0; i < 7; ++i) {
            AddEdge(FormattableString.Invariant($"Modules/Meals/tests/MealTests.Operation{i}.cs"), symbol, [port], isTest: true);
        }
        ModuleContractScope scope = await _reader.ReadAsync([port], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        ModuleContractLink fromService = Assert.Single((await _reader.ReadAsync([service], "current", CancellationToken.None)).Links);
        Assert.Multiple(
            () => Assert.Equal([Create, Update, service, transfer], link.OwnerReferencePaths),
            () => Assert.Equal(4, link.OwnerReferenceCount),
            () => Assert.Equal([foreign], link.ConsumerPaths),
            () => Assert.Equal(1, link.ConsumerCount),
            () => Assert.Equal(["Gamification"], link.ConsumerAreas),
            () => Assert.Equal([handlerTest], link.HandlerTestPaths),
            () => Assert.Equal(7, link.TestPaths.Count),
            () => Assert.False(scope.Truncated),
            () => Assert.Equal(port, fromService.DeclarationPath),
            () => Assert.Equal(2, fromService.TestPaths.Count));
    }

    [Fact]
    public async Task ReadAsync_GeneratedClientUsesImportedModelAndKeepsHttpAmbiguityExplicit() {
        AddImplementationGraph();
        const string symbol = "PaymentHttpRequest";
        const string request = "Modules/Billing/Presentation/Requests/PaymentHttpRequest.cs";
        const string model = "FoodDiary.Telegram.Bot/Api/Generated/Model/PaymentHttpRequest.cs";
        const string caller = "FoodDiary.Telegram.Bot/Worker.Payments.cs";
        const string controller = "Modules/Billing/Presentation/Controllers/PaymentController.cs";
        foreach (string reference in new[] { caller, controller, "FoodDiary.Telegram.Bot/Api/Generated/Api/PaymentsApi.cs" }) {
            AddEdge(reference, symbol, [model, request]);
        }
        Execute("""
            INSERT INTO files VALUES (4, 'FoodDiary.Telegram.Bot/Api/Generated/Model/PaymentHttpRequest.cs'),
                (5, 'FoodDiary.Telegram.Bot/Worker.Payments.cs'),
                (6, 'FoodDiary.Telegram.Bot/Api/Generated/Api/PaymentsApi.cs'),
                (7, 'Modules/Billing/Presentation/Requests/PaymentHttpRequest.cs');
            INSERT INTO typed_edges VALUES (4,'declared-namespace','Bot.Generated.Model',4),
                (5,'namespace-import','Bot.Generated.Model',2), (6,'namespace-import','Bot.Generated.Model',3),
                (7,'declared-namespace','Billing.Requests',3);
            """, "");
        foreach (string seed in new[] { request, model, caller, controller }) {
            ModuleContractScope scope = await _reader.ReadAsync([seed], "current", CancellationToken.None);
            Assert.Multiple(
                () => Assert.True(scope.Ready, scope.UnavailableReason),
                () => Assert.Empty(scope.Links),
                () => Assert.Equal(1, scope.AmbiguousContracts),
                () => Assert.Equal([new GeneratedClientReference(symbol, request, model, caller)], scope.GeneratedClientReferences));
        }
        for (int i = 0; i < 5; ++i) {
            string alternate = FormattableString.Invariant($"FoodDiary.Telegram.Bot/Other{i}.cs");
            AddEdge(alternate, symbol, [model, request]);
            Execute("""
                INSERT INTO files(path) VALUES ($value);
                INSERT INTO typed_edges VALUES (last_insert_rowid(), 'namespace-import', 'Bot.Generated.Model', 2);
                """, alternate);
        }
        foreach (string[] seeds in new string[][] { [caller, request], [request, caller] }) {
            ModuleContractScope crowded = await _reader.ReadAsync(seeds, "current", CancellationToken.None);
            Assert.Multiple(
                () => Assert.True(crowded.Truncated),
                () => Assert.Equal(["generated-clients"], crowded.TruncationReasons),
                () => Assert.Equal(4, crowded.GeneratedClientReferences!.Count),
                () => Assert.Equal(caller, crowded.GeneratedClientReferences![0].ConsumerPath));
        }
        Execute("""
            DELETE FROM typed_edges WHERE file_id > 7;
            INSERT INTO typed_edges VALUES (5,'namespace-import','Billing.Requests',3);
            """, "");
        ModuleContractScope ambiguous = await _reader.ReadAsync([request], "current", CancellationToken.None);
        Assert.Empty(ambiguous.GeneratedClientReferences ?? []);
        Execute("DELETE FROM typed_edges WHERE file_id=5", "");
        ModuleContractScope unrelated = await _reader.ReadAsync([request], "current", CancellationToken.None);
        Assert.Empty(unrelated.GeneratedClientReferences ?? []);
    }

    [Fact]
    public async Task ReadAsync_DoesNotLetCommonIdsDisplaceFocusedPortsOrExplicitDeclarations() {
        const string id = "Modules/Users/Domain.Contracts/ValueObjects/Ids/UserId.cs";
        AddEdge(Create, "UserId", [id]);
        for (int i = 0; i < 8; i++) {
            string symbol = FormattableString.Invariant($"A{i}Id");
            AddEdge(Create, symbol, [$"Modules/Other/Domain.Contracts/{symbol}.cs"]);
        }
        ModuleContractScope result = await _reader.ReadAsync([Create, id], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal("UserId", result.Links[0].Symbol),
            () => Assert.Equal(Symbol, result.Links[1].Symbol),
            () => Assert.Equal(10, result.MatchingContracts),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.True(result.Truncated));
    }

    [Fact]
    public async Task ReadAsync_WidelyUsedIdCannotDisplaceALaterSpecificContractUnlessRequested() {
        const string first = "Modules/Ai/Infrastructure/FoodRecognitionJobStore.cs";
        const string later = "Modules/Dashboard/Application/DashboardLoader.cs";
        const string id = "Modules/Users/Domain.Contracts/ValueObjects/Ids/UserId.cs";
        AddEdge(first, "UserId", [id]);
        for (int i = 0; i < 5; i++) {
            string symbol = FormattableString.Invariant($"IRecognitionReader{i}");
            AddEdge(first, symbol, [$"Modules/Meals/Contracts/{symbol}.cs"]);
            AddEdge(FormattableString.Invariant($"Modules/Other{i}/Application/Reader.cs"), "UserId", [id]);
        }
        AddEdge(later, "MealId", ["Modules/Meals/Domain.Contracts/ValueObjects/Ids/MealId.cs"]);

        ModuleContractScope broad = await _reader.ReadAsync([first, later], "current", CancellationToken.None);
        ModuleContractScope named = await _reader.ReadAsync([first, later, id], "current", CancellationToken.None);
        var requested = new SqliteModuleContractReader(_root, queryTerms: ["userid"]);
        ModuleContractScope bySymbol = await requested.ReadAsync([first, later], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.True(broad.Truncated),
            () => Assert.Equal(7, broad.MatchingContracts),
            () => Assert.Equal(6, broad.Links.Count),
            () => Assert.Equal("MealId", broad.Links[^1].Symbol),
            () => Assert.Null(broad.AdditionalContractSymbols),
            () => Assert.DoesNotContain(broad.Links, link => string.Equals(link.Symbol, "UserId", StringComparison.Ordinal)),
            () => Assert.Equal("UserId", named.Links[0].Symbol),
            () => Assert.Equal(6, named.Links[0].ConsumerAreaCount),
            () => Assert.Equal("UserId", bySymbol.Links[0].Symbol));
    }

    [Fact]
    public async Task ReadAsync_PrefersEarlierConsumersAndBoundsTheAreaSummary() {
        const string secondary = "Modules/Recipes/Application/UnrelatedHandler.cs";
        for (int i = 0; i < 15; i++) {
            AddEdge(FormattableString.Invariant($"Modules/Other{i}/Application/Reader.cs"));
        }
        ModuleContractScope result = await _reader.ReadAsync([Update, secondary, Create], "current", CancellationToken.None);
        ModuleContractLink primary = result.Links[0];
        Assert.Multiple(
            () => Assert.Equal(Symbol, primary.Symbol),
            () => Assert.Equal(Update, primary.ConsumerPaths[0]),
            () => Assert.Equal(Create, primary.ConsumerPaths[1]),
            () => Assert.Equal(16, primary.ConsumerAreaCount),
            () => Assert.Equal(12, primary.ConsumerAreas!.Count),
            () => Assert.Equal("Meals", primary.ConsumerAreas![0]),
            () => Assert.True(result.Truncated));
    }

    [Fact]
    public async Task ReadAsync_ExplainsMissingProjectionInsteadOfReturningEmptyResults() {
        Execute("DROP TABLE module_contract_edges;", "");
        ModuleContractScope result = await _reader.ReadAsync([Definition], "current", CancellationToken.None);
        Assert.False(result.Ready);
        Assert.Equal("backend-contract-edges-missing", result.UnavailableReason);
    }

    [Theory]
    [InlineData("change_set_fingerprint", "snapshot-mismatch")]
    [InlineData("query_source:contracts", "backend-contract-projection-stale")]
    public async Task ReadAsync_RejectsStaleMetadata(string key, string reason) {
        Execute("UPDATE metadata SET value='stale' WHERE key=$value;", key);
        ModuleContractScope result = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.False(result.Ready),
            () => Assert.Equal(reason, result.UnavailableReason),
            () => Assert.Empty(result.Links));
    }

    [Fact]
    public async Task ReadAsync_ReportsStaleSourceBeforeInvalidEdgesAndSurfacesErrorsForCurrentSource() {
        Execute("ALTER TABLE module_contract_edges RENAME COLUMN consumer TO invalid_consumer;", "");
        await File.WriteAllTextAsync(_index, "{}");
        ModuleContractScope stale = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        await File.WriteAllTextAsync(_index, Source);
        ModuleContractScope invalid = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal("backend-contract-projection-stale", stale.UnavailableReason),
            () => Assert.Empty(stale.Links),
            () => Assert.Equal("sqlite-error-1", invalid.UnavailableReason),
            () => Assert.Empty(invalid.Links));
    }

    [Fact]
    public async Task ReadAsync_RejectsMissingFilesAndHonoursCancellation() {
        File.Delete(_index);
        ModuleContractScope missingSource = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        File.Delete(_database);
        ModuleContractScope missingDatabase = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.False(missingSource.Ready),
            () => Assert.Equal("database-missing", missingDatabase.UnavailableReason),
            () => Assert.False(File.Exists(_database)));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            _reader.ReadAsync([Create], "current", new CancellationToken(canceled: true)));
    }

    private const string CleanupHandler = "Modules/Users/Application/Commands/Cleanup/CleanupCommandHandler.cs";
    private const string CleanupPort = "Modules/Users/Application.Abstractions/IUserCleanup.cs";
    private const string CleanupImplementation = "Modules/Users/Infrastructure/AccountCleanupService.cs";
    private const string Participant = "Modules/Users/Contracts/IUserDataParticipant.cs";
    private const string Provider = "Modules/Meals/Infrastructure/MealCleanup.cs";

    private void AddImplementationGraph() {
        Execute("""
            CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT UNIQUE);
            CREATE TABLE symbols(file_id INTEGER, kind TEXT, line INTEGER);
            INSERT INTO symbols VALUES (1,'class',8), (2,'class',5), (3,'class',1);
            CREATE TABLE typed_edges(file_id INTEGER, kind TEXT, target TEXT, line INTEGER);
            INSERT INTO files VALUES (1, 'Modules/Users/Infrastructure/AccountCleanupService.cs'),
                (2, 'Modules/Meals/Infrastructure/MealCleanup.cs'),
                (3, 'Modules/Meals/Infrastructure/ModuleRegistration.cs');
            INSERT INTO typed_edges VALUES (1,'type-inheritance','IUserCleanup',10),
                (1,'method-call','UseTransactionAsync',29), (1,'method-call','SaveAsync',30),
                (2,'type-inheritance','IUserDataParticipant',5),
                (3,'method-call','IUserDataParticipant',22);
            """, "");
        AddEdge(CleanupHandler, "IUserCleanup", [CleanupPort]);
        AddEdge(CleanupImplementation, "IUserCleanup", [CleanupPort]);
        AddEdge(CleanupImplementation, "IUserDataParticipant", [Participant]);
        AddEdge(Provider, "IUserDataParticipant", [Participant]);
        AddEdge("Modules/Meals/Infrastructure/ModuleRegistration.cs", "IUserDataParticipant", [Participant]);
        AddEdge(Test, "IUserDataParticipant", [Participant], isTest: true);
        AddEdge(Provider, "IUnrelated", ["Modules/Other/Contracts/IUnrelated.cs"]);
    }

    [Fact]
    public async Task ReadAsync_NamedImplementationKeepsItsPortEvenWhenTheSeedIsAnotherCaller() {
        AddImplementationGraph();
        const string caller = "FoodDiary.ReadModel.Composition/Dashboard/CompositionReader.cs";
        AddEdge(caller, "IUserDataParticipant", [Participant]);
        for (int i = 0; i < 7; i++) {
            string symbol = FormattableString.Invariant($"ICatalogReader{i}");
            AddEdge(caller, symbol, [$"Modules/Products/Contracts/{symbol}.cs"]);
        }
        var reader = new SqliteModuleContractReader(_root, queryTerms: ["mealcleanup"]);
        ModuleContractScope result = await reader.ReadAsync([caller], "current", CancellationToken.None);
        ModuleContractLink port = Assert.Single(result.Links, row =>
            string.Equals(row.DeclarationPath, Participant, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Equal([Provider], port.ImplementationPaths),
            () => Assert.Equal(6, result.Links.Count),
            () => Assert.Equal(8, result.MatchingContracts),
            () => Assert.Equal(["links"], result.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_DirectMessageRanksBeforeIndirectParticipantsForSingleHandler() {
        AddImplementationGraph();
        const string symbol = "ReadUsageQuery";
        const string declaration = "Modules/Meals/Contracts/ReadUsageQuery.cs";
        const string handler = "Modules/Meals/Application/Queries/ReadUsage/ReadUsageQueryHandler.cs";
        AddEdge(CleanupHandler, symbol, [declaration]);
        AddEdge(handler, symbol, [declaration]);
        ModuleContractScope result = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        Assert.Equal(2, result.Links.Count);
        Assert.Multiple(
            () => Assert.Equal(symbol, result.Links[0].Symbol),
            () => Assert.Equal([handler], result.Links[0].OwnerReferencePaths),
            () => Assert.Equal(CleanupImplementation, result.Links[1].Via!.ImplementationPath));
    }

    [Fact]
    public async Task ReadAsync_IndirectAmbiguityIsIndependentOfEdgeInsertionOrder() {
        AddImplementationGraph();
        const string alternate = "Modules/Zones/Contracts/IUserDataParticipant.cs";
        AddEdge(CleanupImplementation, "IUserDataParticipant", [alternate]);
        ModuleContractScope first = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        Execute("DELETE FROM module_contract_edges WHERE symbol='IUserDataParticipant'", "");
        AddEdge(CleanupImplementation, "IUserDataParticipant", [alternate]);
        AddEdge(CleanupImplementation, "IUserDataParticipant", [Participant]);
        AddEdge(Provider, "IUserDataParticipant", [Participant]);
        AddEdge("Modules/Meals/Infrastructure/ModuleRegistration.cs", "IUserDataParticipant", [Participant]);
        AddEdge(Test, "IUserDataParticipant", [Participant], isTest: true);
        ModuleContractScope second = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        Assert.Multiple(
            () => Assert.True(first.Ready && second.Ready),
            () => Assert.Empty(first.Links),
            () => Assert.Empty(second.Links),
            () => Assert.Equal(1, first.AmbiguousContracts),
            () => Assert.Equal(first.AmbiguousContracts, second.AmbiguousContracts));
    }

    [Fact]
    public async Task ReadAsync_FollowsOneLocalImplementationToParticipantsAndTransactionCalls() {
        AddImplementationGraph();
        ModuleContractScope result = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        Assert.True(result.Ready, result.UnavailableReason);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal("IUserDataParticipant", link.Symbol),
            () => Assert.Equal(new ModuleContractBridge(CleanupHandler, "IUserCleanup", CleanupPort, CleanupImplementation), link.Via),
            () => Assert.Equal([Provider], link.ImplementationPaths!),
            () => Assert.Equal(1, link.ImplementationCount),
            () => Assert.Equal(2, link.ConsumerCount),
            () => Assert.Equal([Test], link.TestPaths),
            () => Assert.Equal([new ModuleTransactionCall(CleanupImplementation, "UseTransactionAsync", 29)], result.TransactionCalls!));
    }

    [Fact]
    public async Task ReadAsync_FocusedLocalDeclarationFindsParticipantsThroughItsOnlyOwnerImplementation() {
        AddImplementationGraph();
        ModuleContractScope result = await _reader.ReadAsync([CleanupPort], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal("IUserDataParticipant", link.Symbol),
            () => Assert.Equal(new ModuleContractBridge(CleanupPort, "IUserCleanup", CleanupPort, CleanupImplementation), link.Via),
            () => Assert.Equal([Provider], link.ImplementationPaths!),
            () => Assert.Equal(2, link.ConsumerCount),
            () => Assert.Equal([Test], link.TestPaths));

        ModuleContractScope broad = await _reader.ReadAsync([CleanupPort, Definition], "current", CancellationToken.None);
        Assert.Equal(Symbol, Assert.Single(broad.Links).Symbol);
    }

    [Fact]
    public async Task ReadAsync_ApplicationInterfaceOnlyAnchorsAnOwnerBridge() {
        AddImplementationGraph();
        const string localPort = "Modules/Users/Application/Common/IUserCleanup.cs";
        Execute("UPDATE module_contract_edges SET declaration = $value WHERE symbol = 'IUserCleanup'", localPort);
        AddEdge(Create, "IUserCleanup", [localPort]);
        ModuleContractScope result = await _reader.ReadAsync([localPort], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Equal("IUserDataParticipant", link.Symbol);
        Assert.Equal(new ModuleContractBridge(localPort, "IUserCleanup", localPort, CleanupImplementation), link.Via);
        const string foreign = "Modules/Other/Infrastructure/OtherCleanup.cs";
        Execute("UPDATE files SET path=$value WHERE id=1", foreign);
        Execute("UPDATE module_contract_edges SET consumer=$value WHERE consumer='Modules/Users/Infrastructure/AccountCleanupService.cs'", foreign);
        AddEdge(foreign, "IOtherParticipant", ["Modules/Other/Contracts/IOtherParticipant.cs"]);
        AddEdge(Create, "IOtherParticipant", ["Modules/Other/Contracts/IOtherParticipant.cs"]);
        ModuleContractScope moved = await _reader.ReadAsync([localPort], "current", CancellationToken.None);
        Assert.Empty(moved.Links);
    }

    [Fact]
    public async Task ReadAsync_EntryFromAnotherModuleCanReachTheServiceOwnersParticipants() {
        AddImplementationGraph();
        AddEdge(Create, "IUserCleanup", [CleanupPort]);
        ModuleContractScope result = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        ModuleContractLink participant = Assert.Single(result.Links, l => l.Via is not null);
        Assert.Multiple(
            () => Assert.Equal(Create, participant.Via!.SourcePath),
            () => Assert.Equal("IUserDataParticipant", participant.Symbol),
            () => Assert.DoesNotContain(result.Links, l => string.Equals(l.Symbol, "IUnrelated", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task ReadAsync_OwnerHandlerFindsForeignImplementationButRegistrationDoesNotInventOne() {
        AddImplementationGraph();
        AddEdge(CleanupHandler, "IUserDataParticipant", [Participant]);
        ModuleContractScope result = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        ModuleContractLink direct = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Null(direct.Via),
            () => Assert.Equal([Provider], direct.ImplementationPaths!),
            () => Assert.DoesNotContain(CleanupHandler, direct.ConsumerPaths, StringComparer.Ordinal),
            () => Assert.Empty(result.TransactionCalls!));
    }

    [Fact]
    public async Task ReadAsync_DerivedInterfaceDoesNotHideBridgeWhenImplementationIsAlreadyASeed() {
        AddImplementationGraph();
        const string implementation = "Modules/Users/Infrastructure/CleanupBatch.cs";
        Execute("UPDATE files SET path=$value WHERE id=1", implementation);
        AddEdge(implementation, "IUserCleanup", [CleanupPort]);
        AddEdge(implementation, "IUserDataParticipant", [Participant]);
        AddEdge("Modules/Users/Contracts/Derived.cs", "IUserCleanup", [CleanupPort]);
        Execute("""
            INSERT INTO files VALUES (4,'Modules/Users/Contracts/Derived.cs');
            INSERT INTO symbols VALUES (4,'class',1), (4,'interface',8);
            INSERT INTO typed_edges VALUES (4,'type-inheritance','IUserCleanup',10);
            """, "");
        ModuleContractScope result = await _reader.ReadAsync([CleanupHandler, implementation], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.Equal("IUserDataParticipant", link.Symbol),
            () => Assert.Equal(new ModuleContractBridge(CleanupHandler, "IUserCleanup", CleanupPort, implementation), link.Via));
    }

    [Fact]
    public async Task ReadAsync_AmbiguousOrMissingServiceImplementationCannotBridgeContracts() {
        AddImplementationGraph();
        AddEdge("Modules/Users/Infrastructure/Alternate.cs", "IUserCleanup", [CleanupPort]);
        Execute("""
            INSERT INTO files VALUES (4,'Modules/Users/Infrastructure/Alternate.cs');
            INSERT INTO symbols VALUES (4,'class',7);
            INSERT INTO typed_edges VALUES (4,'type-inheritance','IUserCleanup',8);
            """, "");
        ModuleContractScope several = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        Assert.Empty(several.Links);
        ModuleContractScope declaration = await _reader.ReadAsync([CleanupPort], "current", CancellationToken.None);
        Assert.Empty(declaration.Links);
        Execute("DELETE FROM typed_edges WHERE target='IUserCleanup'", "");
        ModuleContractScope none = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        Assert.Empty(none.Links);
    }

    [Fact]
    public async Task ReadAsync_FocusedPortPrefersDistinctImplementationsOverRegistrationsAndKeepsCounts() {
        AddImplementationGraph();
        for (int i = 0; i < 8; ++i) {
            string root = FormattableString.Invariant($"Modules/M{i}/Infrastructure");
            string path = $"{root}/Persistence/Provider.cs";
            AddEdge(path, "IUserDataParticipant", [Participant]);
            AddEdge($"{root}/ModuleRegistration.cs", "IUserDataParticipant", [Participant]);
            Execute("""
                INSERT INTO files(path) VALUES ($value);
                INSERT INTO typed_edges VALUES (last_insert_rowid(),'type-inheritance','IUserDataParticipant',1);
                INSERT INTO symbols SELECT id,'record',1 FROM files WHERE path=$value;
                """, path);
        }
        ModuleContractScope scope = await _reader.ReadAsync([Participant], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        ModuleContractScope fromProvider = await _reader.ReadAsync([Provider], "current", CancellationToken.None);
        ModuleContractLink selected = Assert.Single(fromProvider.Links, l =>
            string.Equals(l.DeclarationPath, Participant, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.True(scope.Truncated),
            () => Assert.Equal(18, link.ConsumerCount),
            () => Assert.Equal(9, link.ImplementationCount),
            () => Assert.Equal(8, link.ConsumerPaths.Count),
            () => Assert.Equal(link.ImplementationPaths, link.ConsumerPaths),
            () => Assert.Equal(Provider, selected.ImplementationPaths![0]),
            () => Assert.Equal(Provider, selected.ConsumerPaths[0]),
            () => Assert.Equal(8, link.ConsumerPaths.Select(path => path.Split('/')[1]).Distinct(StringComparer.Ordinal).Count()));
    }

    [Fact]
    public async Task ReadAsync_NamedOwnerAndImplementationRemainVisibleThroughAServiceBridge() {
        AddImplementationGraph();
        const string owner = "Modules/Users/Application/StartCleanupCommandHandler.cs";
        AddEdge(owner, "IUserDataParticipant", [Participant]);
        for (int i = 0; i < 5; i++) {
            string path = FormattableString.Invariant($"Modules/Another{i}/Infrastructure/Provider.cs");
            AddEdge(path, "IUserDataParticipant", [Participant]);
            AddEdge(FormattableString.Invariant($"Modules/Users/Application/Caller{i}.cs"), "IUserDataParticipant", [Participant]);
            Execute("""
                INSERT INTO files(path) VALUES ($value);
                INSERT INTO typed_edges VALUES (last_insert_rowid(),'type-inheritance','IUserDataParticipant',1);
                INSERT INTO symbols SELECT id,'class',1 FROM files WHERE path=$value;
                """, path);
        }

        var reader = new SqliteModuleContractReader(_root, queryTerms: ["mealcleanup", "startcleanupcommandhandler"]);
        ModuleContractScope scope = await reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(scope.Links);
        Assert.Multiple(
            () => Assert.Equal(Provider, link.ConsumerPaths[0]),
            () => Assert.Equal(Provider, link.ImplementationPaths![0]),
            () => Assert.Equal(owner, link.OwnerReferencePaths![0]),
            () => Assert.Equal(4, link.ImplementationPaths!.Count),
            () => Assert.Equal(4, link.OwnerReferencePaths!.Count),
            () => Assert.Equal(["consumers", "implementations", "owner-references"], scope.TruncationReasons));
    }

    [Fact]
    public async Task ReadAsync_ReportsBridgeAndOwnerBudgetsEvenWhenTheOnlyContractFits() {
        AddImplementationGraph();
        for (int i = 0; i < 6; i++) {
            string symbol = FormattableString.Invariant($"IZCleanup{i}");
            string port = $"Modules/Users/Application.Abstractions/{symbol}.cs";
            AddEdge(CleanupHandler, symbol, [port]);
            AddEdge(CleanupImplementation, symbol, [port]);
            Execute("INSERT INTO typed_edges VALUES (1,'type-inheritance',$value,10)", symbol);
            AddEdge(FormattableString.Invariant($"Modules/Users/Application/Caller{i}.cs"), "IUserDataParticipant", [Participant]);
        }

        ModuleContractScope result = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(["bridges", "owner-references"], result.TruncationReasons),
            () => Assert.Equal(1, result.MatchingContracts),
            () => Assert.Equal(4, link.OwnerReferencePaths!.Count),
            () => Assert.Equal(7, link.OwnerReferenceCount));
    }

    [Fact]
    public async Task ReadAsync_BoundsImplementationAndTransactionEvidenceWithoutLosingCounts() {
        AddImplementationGraph();
        for (int i = 0; i < 8; ++i) {
            string path = FormattableString.Invariant($"Modules/M{i}/Infrastructure/Provider.cs");
            AddEdge(path, "IUserDataParticipant", [Participant]);
            Execute("""
                INSERT INTO files(path) VALUES ($value);
                INSERT INTO typed_edges VALUES (last_insert_rowid(),'type-inheritance','IUserDataParticipant',1);
                INSERT INTO symbols SELECT id,'record',1 FROM files WHERE path=$value;
                INSERT INTO typed_edges VALUES (1,'method-call','UseTransactionAsync',100 + (SELECT COUNT(*) FROM files));
                """, path);
        }
        ModuleContractScope result = await _reader.ReadAsync([CleanupHandler], "current", CancellationToken.None);
        ModuleContractLink link = Assert.Single(result.Links);
        Assert.Multiple(
            () => Assert.True(result.Truncated),
            () => Assert.Equal(9, link.ImplementationCount),
            () => Assert.Equal(["consumers", "implementations", "transaction-calls"], result.TruncationReasons),
            () => Assert.Equal(4, link.ImplementationPaths!.Count),
            () => Assert.Equal(6, result.TransactionCalls!.Count));
    }

    [Fact]
    public async Task ReadAsync_NormalizesSplitCrLfAndDetectsSameTimeSameLengthReplacements() {
        string source = new string(' ', (128 * 1024) - 1) + "\r\n{}\r";
        await File.WriteAllTextAsync(_index, source);
        DateTime stamp = File.GetLastWriteTimeUtc(_index);
        Execute("UPDATE metadata SET value=$value WHERE key='query_source:contracts'",
            Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(source.Replace("\r\n", "\n", StringComparison.Ordinal)))));
        ModuleContractScope original = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.True(original.Ready, original.UnavailableReason);
        await File.WriteAllTextAsync(_index, source.Replace("{}", "[]", StringComparison.Ordinal));
        File.SetLastWriteTimeUtc(_index, stamp);
        ModuleContractScope stale = await _reader.ReadAsync([Create], "current", CancellationToken.None);
        Assert.Equal("backend-contract-projection-stale", stale.UnavailableReason);
    }

    private void AddEdge(string path, string symbol = Symbol, string[]? definitions = null, bool isTest = false) =>
        Execute("""
            INSERT INTO module_contract_edges
            SELECT json_extract($value,'$.contract'), value, json_extract($value,'$.consumerPath'),
                   json_extract($value,'$.isTest'), json_array_length($value,'$.definitionPaths')
            FROM json_each($value,'$.definitionPaths');
            """,
            JsonSerializer.Serialize(new { contract = symbol, definitionPaths = definitions ?? [Definition], consumerPath = path, isTest }));

    private void Execute(string sql, string value) {
        using SqliteConnection connection = new($"Data Source={_database};Pooling=False");
        connection.Open();
        using SqliteCommand command = connection.CreateCommand();
        command.CommandText = sql;
        command.Parameters.AddWithValue("$value", value);
        command.ExecuteNonQuery();
    }

    public void Dispose() => Directory.Delete(_root, recursive: true);
}
