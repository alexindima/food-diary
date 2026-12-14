using System.Text.Json;
using FoodDiary.Development.Mcp.Tools;
using ModelContextProtocol.Protocol;
using NSubstitute;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    private const string WritePath = "Modules/Inventory/Contracts/Commands/UpdateStock/UpdateStockCommand.cs";
    private const string WriteHandler = "Modules/Inventory/Application/Commands/UpdateStock/UpdateStockCommandHandler.cs";
    private const string IntegrationTest = "Hosts/tests/Inventory.IntegrationTests/UpdateStockTests.cs";

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task WriteGuarantees_TraceIncludesConditionalReplayAndPrioritizesAnnotatedTests(bool detailed) {
        CreateWriteFixture("IIdempotentAtomicCommand");
        ExecuteBatchFixtureSql("""
            INSERT INTO typed_edges VALUES (1,'type-inheritance','ICommand<Result<int>>',6);
            INSERT INTO typed_edges VALUES (1,'declared-namespace','Example.Stock',3);
            INSERT INTO typed_edges VALUES (3,'write-guarantee','Example.Stock.UpdateStockCommand',13);
            INSERT INTO typed_edges VALUES (3,'write-guarantee','Example.Other.UpdateStockCommand',14);
            INSERT INTO typed_edges VALUES (3,'write-guarantee','UpdateStockCommand',37);
            INSERT INTO typed_edges VALUES (3,'write-guarantee','OtherCommand',42);
            INSERT INTO file_tokens VALUES (3,'UpdateStockCommand');
            """);
        IWikiCommandExecutor executor = Substitute.For<IWikiCommandExecutor>();
        IChangeSetSnapshotService snapshots = Substitute.For<IChangeSetSnapshotService>();
        snapshots.GetAsync(Arg.Any<CancellationToken>()).Returns(new ChangeSetSnapshot("head", "fixture-change-set", [], DateTimeOffset.UtcNow));
        executor.ExecuteAsync("trace", Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(WikiOutputParser.Parse("trace", WriteTrace().GetRawText(), _fixtureRoot, "head"));
        var tool = new WikiTools(new WikiQueryService(executor, snapshots, repositoryRoot: _fixtureRoot), Substitute.For<IServerStatusService>());

        CallToolResult result = await tool.TraceBackendFlowAsync("UpdateStockCommand", includeDetailedContext: detailed);

        JsonElement data = Assert.IsType<JsonElement>(result.StructuredContent).GetProperty("data");
        JsonElement policy = data.GetProperty("writeGuarantees");
        JsonElement[] tests = [.. policy.GetProperty("tests").EnumerateArray()];
        Assert.Multiple(
            () => Assert.False(data.TryGetProperty("rawOutput", out _)),
            () => Assert.Equal(WritePath, policy.GetProperty("path").GetString()),
            () => Assert.Equal(4, policy.GetProperty("line").GetInt32()),
            () => Assert.Equal("atomic-command-executor", policy.GetProperty("commitOwner").GetString()),
            () => Assert.Equal("durable-receipt-when-operation-present", policy.GetProperty("replayMode").GetString()),
            () => Assert.Equal(["ICommand", "IIdempotentAtomicCommand"], policy.GetProperty("markers").EnumerateArray().Select(item => item.GetString()), StringComparer.Ordinal),
            () => Assert.Equal(3, tests.Length),
            () => Assert.Equal(IntegrationTest, tests[0].GetProperty("path").GetString()),
            () => Assert.Equal("write-guarantee", tests[0].GetProperty("evidence").GetString()),
            () => Assert.Equal(13, tests[0].GetProperty("line").GetInt32()),
            () => Assert.Equal(37, tests[1].GetProperty("line").GetInt32()),
            () => Assert.Equal("symbol-reference", tests[2].GetProperty("evidence").GetString()));
    }

    [Theory]
    [InlineData("ICommand<Result<int>>", "outer-command-pipeline", "no-pipeline-receipt", null)]
    [InlineData("ITransactionalCommand", "outer-command-pipeline", "no-pipeline-receipt", null)]
    [InlineData("IReplayableCommand", "atomic-executor-when-keyed", "durable-receipt-when-operation-present", null)]
    [InlineData("ISerializableReplayableCommand", "serializable-executor-when-keyed", "durable-receipt-when-operation-present", null)]
    [InlineData("IExternalEffectRequest", "external-effect", "unknown", "verify-provider-outcome")]
    [InlineData("IAtomicCommand", "atomic-command-executor", "no-pipeline-receipt", null)]
    [InlineData("IStagedCommand", "caller-save", "caller-defined", null)]
    [InlineData("IRequiresTransaction", "caller-transaction", "caller-defined", null)]
    [InlineData("IIndependentlyCommittedRequest", "independent-commits", "unknown", "request-specific-replay")]
    [InlineData("IRequest<int>", "unknown", "unknown", "no-declared-write-policy")]
    [InlineData("IQuery<int>", "not-applicable", "not-applicable", null)]
    public async Task WriteGuarantees_UsesOnlyResolvedRequestBaseTypes(string marker, string owner, string replay, string? reason) {
        CreateWriteFixture(marker);
        JsonElement semantic = JsonSerializer.SerializeToElement(new {
            request = "UpdateStockCommand",
            requestResolution = "resolved",
            requestDefinition = new { path = WritePath },
        });
        BackendWriteGuarantees policy = await ReadWritePolicyAsync(semantic);
        Assert.Multiple(
            () => Assert.Equal(owner, policy.CommitOwner),
            () => Assert.Equal(replay, policy.ReplayMode),
            () => Assert.Equal(reason, policy.UnknownReason),
            () => Assert.Single(policy.Markers));
    }

    [Fact]
    public async Task WriteGuarantees_HandlerNeedsMatchingMediatorEdgeAndBoundsEvidence() {
        CreateWriteFixture("IRequiresTransaction");
        JsonElement handler = JsonSerializer.SerializeToElement(new {
            symbols = new[] { new { kind = "class", name = "UpdateStockCommandHandler", path = WriteHandler } },
        });
        Assert.Equal("unknown", (await ReadWritePolicyAsync(handler)).CommitOwner);
        ExecuteBatchFixtureSql("""
            INSERT INTO typed_edges VALUES (2,'mediator-handler','UpdateStockCommand',8);
            INSERT INTO typed_edges VALUES (2,'mediator-handler','Result<int>',8);
            WITH RECURSIVE numbers(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM numbers WHERE n<12)
            INSERT INTO typed_edges SELECT 3,'write-guarantee','UpdateStockCommand',n FROM numbers;
            """);
        BackendWriteGuarantees policy = await ReadWritePolicyAsync(handler);
        Assert.Multiple(
            () => Assert.Equal("caller-transaction", policy.CommitOwner),
            () => Assert.Equal(WritePath, policy.Path),
            () => Assert.True(policy.TestsTruncated),
            () => Assert.Equal(8, policy.Tests.Count));
    }

    [Fact]
    public async Task WriteGuarantees_UsesQualifiedEvidenceOnlyForAnExactRequestWithASharedName() {
        CreateWriteFixture("IStagedCommand");
        ExecuteBatchFixtureSql("""
            INSERT INTO files VALUES (6,'Modules/Other/Contracts/UpdateStockCommand.cs');
            INSERT INTO symbols VALUES (6,'UpdateStockCommand','record',8);
            INSERT INTO typed_edges VALUES (1,'declared-namespace','Inventory.Commands',3),
                (6,'declared-namespace','Other.Commands',2),(6,'type-inheritance','ICommand',8),
                (3,'write-guarantee','Other.Commands.UpdateStockCommand',21),
                (3,'write-guarantee','Inventory.Commands.UpdateStockCommand',29),
                (3,'write-guarantee','UpdateStockCommand',39);
            """);
        BackendWriteGuarantees policy = await ReadWritePolicyAsync(WriteTrace());
        Assert.Equal("caller-save", policy.CommitOwner);
        Assert.Equal(29, Assert.Single(policy.Tests).Line);
    }

    [Fact]
    public async Task WriteGuarantees_DoesNotGuessWhenEvidenceIsAmbiguousOrStale() {
        CreateWriteFixture("IAtomicCommand");
        Assert.Equal("snapshot-mismatch", (await ReadWritePolicyAsync(WriteTrace(), "another-snapshot")).UnknownReason);
        Assert.Equal("no-match", (await ReadWritePolicyAsync(JsonSerializer.SerializeToElement(new { status = "no-match" }))).UnknownReason);
        Assert.Equal("ambiguous-trace", (await ReadWritePolicyAsync(JsonSerializer.SerializeToElement(new { requestResolution = "ambiguous" }))).UnknownReason);
        ExecuteBatchFixtureSql("INSERT INTO typed_edges VALUES (1,'type-inheritance','IStagedCommand',6);");
        Assert.Equal("conflicting-markers", (await ReadWritePolicyAsync(WriteTrace())).UnknownReason);
        ExecuteBatchFixtureSql("""
            INSERT INTO files VALUES (6,'Modules/Other/Contracts/UpdateStockCommand.cs');
            INSERT INTO symbols VALUES (6,'UpdateStockCommand','record',8);
            """);
        BackendWriteGuarantees ambiguous = await ReadWritePolicyAsync(WriteTrace());
        Assert.Multiple(
            () => Assert.Equal("unknown", ambiguous.CommitOwner),
            () => Assert.Empty(ambiguous.Tests),
            () => Assert.Empty(ambiguous.Markers));
        ExecuteBatchFixtureSql("DROP TABLE typed_edges;");
        Assert.Equal("sqlite-error-1", (await ReadWritePolicyAsync(WriteTrace())).UnknownReason);
    }

    private Task<BackendWriteGuarantees> ReadWritePolicyAsync(JsonElement trace, string fingerprint = "fixture-change-set") =>
        new SqliteWriteGuaranteeReader(_fixtureRoot).ReadAsync(trace, fingerprint, CancellationToken.None);

    private static JsonElement WriteTrace() => JsonSerializer.SerializeToElement(new {
        query = "UpdateStockCommand",
        symbols = new[] {
            new { kind = "record", name = "UpdateStockCommand", path = WritePath },
            new { kind = "method", name = "UpdateStockCommand", path = IntegrationTest },
        },
    });

    private void CreateWriteFixture(string marker) => ExecuteBatchFixtureSql($"""
        CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT UNIQUE);
        CREATE TABLE symbols(file_id INTEGER, name TEXT, kind TEXT, line INTEGER);
        CREATE TABLE file_tokens(file_id INTEGER, token TEXT);
        CREATE TABLE typed_edges(file_id INTEGER, kind TEXT, target TEXT, line INTEGER);
        INSERT INTO files VALUES (1,'{WritePath}'),(2,'{WriteHandler}'),(3,'{IntegrationTest}'),
            (4,'Modules/Inventory/tests/UpdateStockTests.cs');
        INSERT INTO symbols VALUES (1,'UpdateStockCommand','record',4),(1,'OtherCommand','record',12),
            (2,'UpdateStockCommandHandler','class',7),(3,'UpdateStockCommand','method',42);
        INSERT INTO typed_edges VALUES (1,'type-inheritance','{marker}',6),(1,'type-inheritance','IAtomicCommand',12),
            (1,'type-construction','IIdempotentAtomicCommand',9);
        INSERT INTO file_tokens VALUES (4,'UpdateStockCommand'),(2,'UpdateStockCommand');
        """);
}
