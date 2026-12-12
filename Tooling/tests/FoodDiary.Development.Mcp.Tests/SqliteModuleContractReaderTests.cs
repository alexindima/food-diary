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
            CREATE TABLE query_documents(category TEXT, record_kind TEXT, payload_json TEXT);
            """, Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(Source))));
        AddEdge(Create);
        AddEdge(Update);
        AddEdge(Test, isTest: true);
        AddEdge("Modules/RecentItems/Infrastructure/ModuleRegistration.cs");
        AddEdge("Modules/Recipes/Application/UnrelatedHandler.cs", "IUnrelated", ["Modules/Other/Contracts/IUnrelated.cs"]);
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
            () => Assert.Equal(Update, link.ConsumerPaths[0]),
            () => Assert.Equal(2, link.TestPaths.Count),
            () => Assert.Contains(Test, link.TestPaths, StringComparer.Ordinal));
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

    private void AddEdge(string path, string symbol = Symbol, string[]? definitions = null, bool isTest = false) =>
        Execute("INSERT INTO query_documents VALUES ('contracts','consumer',$value);",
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
