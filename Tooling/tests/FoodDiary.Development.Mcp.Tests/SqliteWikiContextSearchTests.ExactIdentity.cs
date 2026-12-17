using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Fact]
    public async Task SearchAsync_NamedInterfaceAndMembersRequireDeclarationsInTheOwningModule() {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','port','Modules/Stock/Application.Abstractions/IStockWriter.cs','','csharp','IStockWriter SetState GetActiveAsync',''),
                ('code','owner','Modules/Stock/Infrastructure/StockStore.cs','','csharp','StockStore SetState GetActiveAsync',''),
                ('code','foreign','Modules/Catalog/Infrastructure/CatalogStore.cs','','csharp','CatalogStore SetState GetActiveAsync',''),
                ('code','double','Modules/Stock/tests/StockTests.cs','','csharp','StockTests SetState GetActiveAsync',''),
                ('code','partial','Modules/Stock/Infrastructure/StockView.cs','','csharp','StockView SetState' || char(10) || 'GetActiveAsync','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync("IStockWriter SetState GetActiveAsync", 10, "Any",
            module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.Equal(5, found.Candidates.Count);
        Assert.Equal("Modules/Stock/Infrastructure/StockStore.cs", found.Candidates[0].Path);
        Assert.Equal("Modules/Stock/Application.Abstractions/IStockWriter.cs", found.Candidates[1].Path);
        Assert.True(found.Candidates[0].Ambiguous);
        Assert.Single(found.Candidates, item => item.Reasons.Contains("declared members in named interface module", StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("Any", null, true)]
    [InlineData("Tests", null, false)]
    [InlineData("Any", "Modules/Catalog", false)]
    public async Task SearchAsync_ExplicitSourceListRespectsScopeAndTestIntent(string changeType, string? scope, bool promote) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','stock','Modules/Stock/Infrastructure/StockStore.cs','','csharp','StockStore',''),
                ('code','quota','Modules/Stock/Infrastructure/QuotaRepository.cs','','csharp','QuotaRepository',''),
                ('code','cleanup','Modules/Catalog/Infrastructure/ImageCleanupJob.cs','','csharp','ImageCleanupJob',''),
                ('code','tests','Modules/Stock/tests/StockStoreTests.cs','','csharp','StockStoreTests','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync("StockStore QuotaRepository image cleanup", 10, changeType,
            module: null, scopePaths: scope is null ? null : [scope], CancellationToken.None, "fixture-change-set");

        Assert.NotEmpty(found.Candidates);
        Assert.Equal(promote ? 2 : 0, found.Candidates.Count(item =>
            item.Reasons.Contains("explicit source in identifier list", StringComparer.Ordinal)));
        if (promote) {
            Assert.Equal("Modules/Stock/Infrastructure/StockStore.cs", found.Candidates[0].Path);
            Assert.Equal("Modules/Stock/Infrastructure/QuotaRepository.cs", found.Candidates[1].Path);
        }
    }

    [Theory]
    [InlineData("UsageReader.ReadAsync")]
    [InlineData("UsageReader ReadAsync")]
    [InlineData("UsageReader.ReadAsync()")]
    public async Task SearchAsync_PrefersFileDeclaringTheRequestedMember(string query) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','other','A/UsageReader.cs','other','csharp','UsageReader','ReadAsync'),
                ('code','wanted','B/UsageReader.cs','wanted','csharp','UsageReader ReadAsync','UsageReader'),
                ('code','test','Tests/UsageReaderTests.cs','test','csharp','ReadAsync','UsageReader');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult found = await reader.SearchAsync(query, 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        Assert.Equal("B/UsageReader.cs", found.Candidates[0].Path);
        Assert.Contains("file and declared member", found.Candidates[0].Reasons, StringComparer.Ordinal);
        Assert.Equal(2, found.Candidates[0].SameNameCandidateCount);
        Assert.Contains("file in member lookup", found.Candidates[1].Reasons, StringComparer.Ordinal);
    }

    [Fact]
    public async Task SearchAsync_ExactDeclaredFunctionOutranksRelatedFileNamesAsync() {
        await using SqliteConnection connection = new($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','function','.llm-wiki/tools/code-graph-maintenance.mjs','function','typescript','repairWikiReferences repair Wiki References','repair wiki references'),
                ('code','related','.llm-wiki/tools/Manage-LlmWikiRepairLearning.ps1','related','powershell','','repairWikiReferences repair wiki references');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "repairWikiReferences", 5, "Any", module: null, scopePaths: null, CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal(".llm-wiki/tools/code-graph-maintenance.mjs", result.Candidates[0].Path),
            () => Assert.Contains("exact declared symbol identity", result.Candidates[0].Reasons, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("RefreshTokenCommandHandlerTests")]
    [InlineData("RefreshTokenCommandHandlerTests.cs")]
    [InlineData("Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs")]
    public async Task SearchAsync_ExactTestIdentityWinsWithoutChangeTypeAsync(string query) {
        await using SqliteConnection connection = new($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','handler','Modules/Identity/Application/RefreshTokenCommandHandler.cs','handler','csharp','RefreshTokenCommandHandler','refresh token command handler'),
                ('code','test','Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs','test','csharp','RefreshTokenCommandHandlerTests','refresh token command handler tests');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            query, 5, "Any", module: null, scopePaths: null, CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal("Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs", result.Candidates[0].Path),
            () => Assert.Equal("high", result.Candidates[0].Confidence),
            () => Assert.Contains("exact file identity", result.Candidates[0].Reasons, StringComparer.Ordinal));
    }

    [Fact]
    public async Task SearchAsync_SameNamedExactFilesRemainAmbiguousAsync() {
        await using SqliteConnection connection = new($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','first','Modules/First/Domain/TokenSession.cs','first','csharp','TokenSession','token session'),
                ('code','second','Modules/Second/Domain/TokenSession.cs','second','csharp','TokenSession','token session');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "TokenSession", 5, "Any", module: null, scopePaths: null, CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal(2, result.Candidates.Count),
            () => Assert.All(result.Candidates, candidate => Assert.Equal("multiple-exact-identities", candidate.AmbiguityReason)),
            () => Assert.All(result.Candidates, candidate => Assert.Equal("low", candidate.Confidence)));
    }
}
