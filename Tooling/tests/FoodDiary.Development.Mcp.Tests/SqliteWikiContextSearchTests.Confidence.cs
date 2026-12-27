using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Theory]
    [InlineData("Database", "Area/GetItem8QueryHandler.cs", 10)]
    [InlineData("Backend", null, 3)]
    [InlineData("Any", null, 9)]
    public async Task SearchAsync_RecallsEveryNamedSourceOutsideBothPoolsBeforeRoleMatches(
        string changeType, string? anchor, int limit) {
        string policyPath = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        JsonNode policy = JsonNode.Parse(await File.ReadAllTextAsync(policyPath))!;
        policy["candidatePoolLimit"] = 1;
        policy["identityCandidatePoolLimit"] = 1;
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            WITH RECURSIVE items(id) AS (SELECT 1 UNION ALL SELECT id+1 FROM items WHERE id<9)
            INSERT INTO context_search SELECT 'code','item-' || id,'Area/GetItem' || id || 'QueryHandler.cs',
                '','csharp','','' FROM items;
            INSERT INTO context_search VALUES
                ('code','similar','Area/GetItemOverviewQueryHandler.cs','','csharp','Get Item Query Handler',''),
                ('code','partial','Area/Other.GetItem1QueryHandler.cs','','csharp','Get Item Query Handler',''),
                ('query-document','shadow','Area/GetItem1QueryHandler.cs','','catalog','Get Item Query Handler','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        string[] names = [.. Enumerable.Range(1, 9).Select(id => FormattableString.Invariant($"GetItem{id}QueryHandler"))];
        string query = string.Join(", ", names) + ".cs";
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, limit, changeType, module: null, scopePaths: anchor is null ? null : [anchor],
            CancellationToken.None, "fixture-change-set");
        Assert.Multiple(
            () => Assert.Equal(names.Take(limit).Select(name => $"Area/{name}.cs"),
                result.Candidates.Take(9).Select(item => item.Path), StringComparer.Ordinal),
            () => Assert.All(result.Candidates.Take(9), item => Assert.Equal("code", item.RecordType)),
            () => Assert.Equal("medium", result.Candidates[0].Confidence),
            () => Assert.True(result.Candidates.Count <= limit));
    }

    [Theory]
    [InlineData("Tests", null, null)]
    [InlineData("Frontend", null, null)]
    [InlineData("Any", "Stock", null)]
    [InlineData("Backend", null, "Modules/Stock")]
    public async Task SearchAsync_AFileListDoesNotOverrideOtherScopes(string changeType, string? module, string? scope) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','stock','Modules/Stock/StockStore.cs','','csharp','StockStore',''),
                ('code','catalog','Modules/Catalog/CatalogReader.cs','','csharp','CatalogReader','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            "CatalogReader StockStore", 10, changeType, module, scopePaths: scope is null ? null : [scope],
            CancellationToken.None, "fixture-change-set");
        Assert.DoesNotContain(result.Candidates, item =>
            item.Reasons.Contains(SqliteContextSearchReader.ExplicitSourceReason, StringComparer.Ordinal));
    }

    [Theory]
    [InlineData("GetAppleQueryHandler GetBerryQueryHandler GetPeachQueryHandler", "Any", false, null)]
    [InlineData("GetAppleQueryHandler, GetBerryQueryHandler GetPeachQueryHandler", "Database", false, null)]
    [InlineData("GetAppleQueryHandler GetBerryQueryHandler GetPeachQueryHandler", "Any", true, "top-score-margin")]
    [InlineData("GetAppleQueryHandler GetBerryQueryHandler GetPeachQueryHandler missing", "Any", false, "top-score-margin")]
    [InlineData("GetAppleQueryHandler GetBerryQueryHandler GetMissingQueryHandler", "Any", false, "unmatched-query-identifier")]
    public async Task SearchAsync_CloseScoresRequireDistinctRequestedFilesAcrossTheFullPool(
        string query, string changeType, bool duplicate, string? ambiguity) {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','apple','Area/GetAppleQueryHandler.cs','','csharp','GetAppleQueryHandler',''),
                ('code','berry','Area/GetBerryQueryHandler.cs','','csharp','GetBerryQueryHandler',''),
                ('code','peach','Area/GetPeachQueryHandler.cs','','csharp','GetPeachQueryHandler','');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        if (duplicate) {
            // The duplicate of the third source falls outside the one-result window.
            ExecuteBatchFixtureSql("""
                INSERT INTO context_search VALUES
                    ('code','other','Other/GetPeachQueryHandler.cs','','csharp','GetPeachQueryHandler','');
                INSERT INTO context_search_identity(rowid,path,title)
                    SELECT rowid,path,title FROM context_search WHERE path = 'Other/GetPeachQueryHandler.cs';
                """);
        }
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, 1, changeType, module: null, scopePaths: changeType is "Database" ? ["Area/Store.cs"] : null,
            CancellationToken.None, "fixture-change-set");
        WikiContextSearchCandidate first = Assert.Single(result.Candidates);
        Assert.Multiple(
            () => Assert.InRange(first.ScoreMargin ?? -1, 0, 15),
            () => Assert.Equal(ambiguity is not null, first.Ambiguous),
            () => Assert.Equal(ambiguity, first.AmbiguityReason),
            () => Assert.Equal(ambiguity is null ? "medium" : "low", first.Confidence),
            () => Assert.Equal(ambiguity is null, first.Reasons.Contains("distinct requested source files", StringComparer.Ordinal)));
    }

    [Theory]
    [InlineData("astral orchard session", "Backend", true)]
    [InlineData("refresh astral orchard session", "Backend", false)]
    [InlineData("calculate astral orchard progress", "Backend", false)]
    [InlineData("send astral orchard session reminder", "Backend", false)]
    [InlineData("отправить напоминание о прогрессе astral orchard", "Backend", false)]
    [InlineData("astral orchard session", "Any", false)]
    public async Task SearchAsync_MovedDomainEntitiesRetainApplicableStateRolesAsync(string query, string changeType, bool stateRole) {
        await using var connection = new SqliteConnection($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','entity','Modules/Astral/Domain/Entities/AstralOrchardSession.cs','entity','csharp',
                    'AstralOrchardSession','astral orchard session progress'),
                ('code','migration','FoodDiary.Infrastructure/Migrations/AddAstralOrchardSession.cs','migration','csharp',
                    'AddAstralOrchardSession','astral orchard session progress');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            query, 10, changeType, module: null, scopePaths: null, CancellationToken.None,
            expectedChangeSetFingerprint: "fixture-change-set");
        Assert.True(result.Ready);
        WikiContextSearchCandidate entity = Assert.Single(result.Candidates, candidate => candidate.Path.StartsWith("Modules/Astral/", StringComparison.Ordinal));
        Assert.Equal(stateRole, entity.Reasons.Any(reason => reason.StartsWith("structural role domain-state-entity-role", StringComparison.Ordinal)));
        if (stateRole) {
            Assert.Equal(entity.Path, result.Candidates[0].Path);
        }
    }

    [Fact]
    public async Task SearchAsync_RecallsCompoundSubjectsWithDistinctPathsDespiteDuplicateRows() {
        string policyPath = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        JsonNode policy = JsonNode.Parse(await File.ReadAllTextAsync(policyPath))!;
        policy["candidatePoolLimit"] = 1;
        policy["identityCandidatePoolLimit"] = 2;
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        await using var connection = new SqliteConnection($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','subject','Modules/Astral/Application/Queries/GetAstralOrchard/GetAstralOrchardQueryHandler.cs',
                    'subject','csharp','Get Astral Orchard Query Handler',$body);
            WITH RECURSIVE rows(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM rows WHERE value < 20)
            INSERT INTO context_search SELECT 'query-document', 'noise-' || value, 'Area/SavedDetails.cs',
                'noise','csharp','read saved details','read saved details astral' FROM rows;
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        command.Parameters.AddWithValue("$body", string.Concat(Enumerable.Repeat("unrelated navigation ", 1000)));
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "read saved astral orchard details", 10, "Backend", module: null, scopePaths: null,
            CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.True(result.Ready);
        Assert.Contains(result.Candidates, candidate => candidate.Path.EndsWith("GetAstralOrchardQueryHandler.cs", StringComparison.Ordinal));
    }

    [Fact]
    public async Task SearchAsync_RecallsLongGuidanceForNamedSubjectOutsideBroadPool() {
        string policyPath = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        JsonNode policy = JsonNode.Parse(await File.ReadAllTextAsync(policyPath))!;
        policy["candidatePoolLimit"] = 1;
        policy["identityCandidatePoolLimit"] = 1;
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        await using var connection = new SqliteConnection($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','policy','Area/ArtemisAccessPolicy.cs','policy','csharp','ArtemisAccessPolicy','Artemis access rules policy'),
                ('agent-guide','guide','AGENTS.md','guide','instructions','Repository instructions',$body),
                ('agent-guide','other','Other/AGENTS.md','other','instructions','Repository instructions','Selene access rules policy');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        command.Parameters.AddWithValue("$body", $"{string.Concat(Enumerable.Repeat("unrelated navigation ", 1000))} Artemis access rules policy");
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "где правила доступа к Artemis только для чтения", 10, "Any", module: null, scopePaths: null,
            CancellationToken.None, expectedChangeSetFingerprint: "fixture-change-set");
        Assert.True(result.Ready);
        WikiContextSearchCandidate guide = Assert.Single(result.Candidates, candidate => string.Equals(candidate.Path, "AGENTS.md", StringComparison.Ordinal));
        Assert.Contains("requested guidance with literal subject", guide.Reasons, StringComparer.Ordinal);
        Assert.DoesNotContain(result.Candidates, candidate => string.Equals(candidate.Path, "Other/AGENTS.md", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("Find frontend and backend water requests")]
    [InlineData("Найди клиентскую и серверную части запроса воды")]
    [InlineData("Find frontend water requests\nand backend water queries")]
    public async Task SearchAsync_MarksMultipleRequestedLayersAsAmbiguous(string query) {
        await using var connection = new SqliteConnection($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','web','FoodDiary.Web.Client/src/app/water.service.ts','web','typescript','WaterService','water frontend backend api requests query'),
                ('code','backend','Modules/Hydration/Application/WaterQueryHandler.cs','backend','csharp','WaterQueryHandler','water frontend backend query');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            query, 10, "Any", module: null, scopePaths: null, CancellationToken.None,
            expectedChangeSetFingerprint: "fixture-change-set");
        Assert.True(result.Ready);
        Assert.NotEmpty(result.Candidates);
        Assert.All(result.Candidates, candidate => {
            Assert.True(candidate.Ambiguous);
            Assert.Equal("low", candidate.Confidence);
            Assert.Equal("multi-layer-request", candidate.AmbiguityReason);
        });
    }

    [Theory]
    [InlineData(0, 0, "high")]
    [InlineData(10000, 0, "medium")]
    [InlineData(10000, 10000, "low")]
    public async Task SearchAsync_CalibratesUnambiguousScoreMargin(int highMinimum, int mediumMinimum, string confidence) {
        string policyPath = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        JsonNode policy = JsonNode.Parse(await File.ReadAllTextAsync(policyPath))!;
        policy["confidenceCalibration"]!["ambiguityMaximumMargin"] = -1;
        policy["confidenceCalibration"]!["highMinimumMargin"] = highMinimum;
        policy["confidenceCalibration"]!["mediumMinimumMargin"] = mediumMinimum;
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        await using var connection = new SqliteConnection($"Data Source={_databasePath}");
        await connection.OpenAsync();
        await using SqliteCommand command = connection.CreateCommand();
        command.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','first','Area/First.cs','first','csharp','First','fruit sample'),
                ('code','second','Area/Second.cs','second','csharp','Second','fruit sample');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """;
        await command.ExecuteNonQueryAsync();
        WikiContextSearchResult result = await new SqliteWikiContextSearch(_fixtureRoot, new WikiRuntimeTelemetry()).SearchAsync(
            "fruit sample", 10, "Any", module: null, scopePaths: null, CancellationToken.None,
            expectedChangeSetFingerprint: "fixture-change-set");
        Assert.True(result.Ready);
        Assert.Equal(2, result.Candidates.Count);
        WikiContextSearchCandidate first = result.Candidates[0];
        Assert.Multiple(() => Assert.False(first.Ambiguous), () => Assert.Equal(confidence, first.Confidence),
            () => Assert.Equal(first.Score - result.Candidates[1].Score, first.ScoreMargin));
    }
}
