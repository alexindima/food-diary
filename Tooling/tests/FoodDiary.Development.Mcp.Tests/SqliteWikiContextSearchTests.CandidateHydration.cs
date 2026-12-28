using System.Globalization;
using System.Collections;
using System.Reflection;
using System.Text.Json;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Fact]
    public async Task SearchAsync_UsesActualDocumentCountWithoutFtsColumnSizes() {
        ExecuteBatchFixtureSql("""
            DROP TABLE context_search;
            CREATE VIRTUAL TABLE context_search USING fts5(
                record_type UNINDEXED, record_key UNINDEXED, path, source_path UNINDEXED,
                category UNINDEXED, title, body, columnsize=0);
            INSERT INTO context_search VALUES
                ('code','one','Area/Tool.ps1','one','fixture','Tool','fixture'),
                ('code','two','Area/Task.ps1','two','fixture','Task','fixture');
            """);
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            "powershell", 10, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");
        Assert.True(result.Ready);
        Assert.Equal(2, result.IndexedDocuments);
        Assert.Equal(2, result.Candidates.Count);
    }

    [Theory]
    [InlineData("powershell")]
    [InlineData("javascript")]
    public async Task CompactCandidates_PreserveRuntimeSuffixSelectionAndFallback(string query) {
        await using SqliteConnection connection = new(new SqliteConnectionStringBuilder { DataSource = _databasePath, Pooling = false }.ToString());
        await connection.OpenAsync();
        ExecuteBatchFixtureSql("""
            INSERT INTO context_search VALUES
              ('code','upper','Area/Tool.PS1','upper','fixture','Tool','fixture'),
              ('code','js','Area/Tool.js','js','fixture','Tool','fixture'),
              ('code','js2','Area/Tool.js','js2','fixture','Tool','fixture'),
              ('code','cjs','Area/Tool.cjs','cjs','fixture','Tool','fixture');
            CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY, path TEXT, extension TEXT);
            CREATE INDEX ix_context_search_features_extension ON context_search_features(extension);
            INSERT INTO context_search_features
              SELECT rowid,path,CASE WHEN path GLOB '*.mjs' THEN '.mjs' WHEN path GLOB '*.cjs' THEN '.cjs'
                WHEN path GLOB '*.js' THEN '.js' WHEN lower(path) GLOB '*.ps1' THEN '.ps1' ELSE '.cs' END FROM context_search;
            """);
        string original = await ReadCandidatePoolAsync(connection, 10, compact: false, query);
        string optimized = await ReadCandidatePoolAsync(connection, 10, compact: true, query);
        Assert.Equal(original, optimized);
        ExecuteBatchFixtureSql("DELETE FROM context_search_features WHERE extension IN ('.js','.ps1');");
        Assert.Equal(original, await ReadCandidatePoolAsync(connection, 10, compact: true, query));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(10)]
    [InlineData(100)]
    public async Task CompactCandidates_PreserveExactPoolsWithDuplicatesAndMissingFeatureRows(int limit) {
        await using SqliteConnection connection = new(new SqliteConnectionStringBuilder { DataSource = _databasePath, Pooling = false }.ToString());
        await connection.OpenAsync();
        await using SqliteCommand setup = connection.CreateCommand();
        setup.CommandText = """
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY, path TEXT);
            """;
        await setup.ExecuteNonQueryAsync();
        await using SqliteCommand insert = connection.CreateCommand();
        insert.CommandText = "INSERT INTO context_search VALUES ('code',$key,$path,$key,'csharp','Star Orchard',$body);";
        for (int index = 0; index < 160; index++) {
            string path = index < 140 ? "Area/Repeated.cs" : "Area/Item" + index.ToString("000", CultureInfo.InvariantCulture) + ".cs";
            insert.Parameters.Clear();
            insert.Parameters.AddWithValue("$key", index.ToString(CultureInfo.InvariantCulture));
            insert.Parameters.AddWithValue("$path", path);
            insert.Parameters.AddWithValue("$body", "star orchard " + new string('x', 4096));
            await insert.ExecuteNonQueryAsync();
        }
        setup.CommandText = """
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            INSERT INTO context_search_features SELECT rowid,path FROM context_search WHERE rowid != 160;
            UPDATE context_search_features SET path=NULL WHERE context_rowid=159;
            """;
        await setup.ExecuteNonQueryAsync();
        string original = await ReadCandidatePoolAsync(connection, limit, compact: false);
        string optimized = await ReadCandidatePoolAsync(connection, limit, compact: true);
        Assert.Equal(original, optimized);
        string absent = await ReadCandidatePoolAsync(connection, limit, compact: true, query: "absent");
        Assert.Equal("[]", absent);
    }

    [Theory]
    [InlineData(1, "first")]
    [InlineData(2, "first,repeat,second")]
    [InlineData(3, "first,repeat,second,third")]
    [InlineData(4, "first,repeat,second,third,tail")]
    public async Task IdentityPools_KeepSourceOrderAndFillMissingSlots(int limit, string expectedKeys) {
        // Only the identity table matches. The strongest hit has no source, the next
        // two share a path, and the final tie is in reverse source order.
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search(rowid,record_type,record_key,path,source_path,category,title,body) VALUES
                (1,'code','first','Area/A.cs','one','code','one','fixture'),
                (2,'code','repeat','Area/A.cs','two','code','two','fixture'),
                (3,'code','tail','Area/Z.cs','three','code','three','fixture'),
                (4,'code','second','Area/B.cs','four','code','four','fixture'),
                (5,'code','third','Area/C.cs','five','code','five','fixture');
            INSERT INTO context_search_identity(rowid,path,title) VALUES
                (1,'alias','star orchard star orchard'),
                (2,'alias','star orchard star orchard'),
                (3,'alias','star orchard'),
                (4,'alias','star orchard'),
                (5,'alias','star orchard'),
                (6,'alias','star orchard star orchard star orchard star orchard');
            CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY, path TEXT);
            INSERT INTO context_search_features VALUES (1,NULL),(2,'Area/Other.cs'),(3,'Area/A.cs'),(6,'Area/Ghost.cs');
            """);
        await using SqliteConnection connection = new(new SqliteConnectionStringBuilder { DataSource = _databasePath, Pooling = false }.ToString());
        await connection.OpenAsync();
        string pool = await ReadCandidatePoolAsync(connection, limit, compact: true);
        using var document = JsonDocument.Parse(pool);
        string[] keys = [.. document.RootElement.EnumerateArray().Select(row => row.GetProperty("RecordKey").GetString()!)];
        Assert.Equal(expectedKeys.Split(','), keys);
        Assert.Equal(pool, await ReadCandidatePoolAsync(connection, limit, compact: false));
    }

    [Fact]
    public async Task SearchAsync_CompactProjectionMatchesMinimalProjection() {
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        WikiContextSearchResult before = await reader.SearchAsync("USDA foods search", 20, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        ExecuteBatchFixtureSql("""
            CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY, path TEXT);
            INSERT INTO context_search_features SELECT rowid,path FROM context_search;
            """);
        WikiContextSearchResult after = await reader.SearchAsync("USDA foods search", 20, "Any", module: null, scopePaths: null,
            CancellationToken.None, "fixture-change-set");
        Assert.Equal(JsonSerializer.Serialize(before with { QueryDurationMilliseconds = 0 }),
            JsonSerializer.Serialize(after with { QueryDurationMilliseconds = 0 }));
    }

    private static async Task<string> ReadCandidatePoolAsync(SqliteConnection connection, int limit, bool compact, string query = "star orchard") {
        string[] terms = query.Split(' ');
        MethodInfo method = typeof(SqliteContextSearchReader).GetMethod("ReadCandidatesAsync", BindingFlags.Static | BindingFlags.NonPublic)!;
        Task work = Assert.IsAssignableFrom<Task>(method.Invoke(null,
            [connection, query, terms, terms, terms, "Any", limit, limit, CancellationToken.None, compact, null]));
        await work;
        IEnumerable records = Assert.IsAssignableFrom<IEnumerable>(work.GetType().GetProperty("Result")!.GetValue(work));
        return JsonSerializer.Serialize(records.Cast<object>());
    }
}
