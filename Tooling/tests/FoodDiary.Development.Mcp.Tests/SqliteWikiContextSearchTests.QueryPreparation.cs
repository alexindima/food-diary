using System.Text.Json.Nodes;

namespace FoodDiary.Development.Mcp.Tests;

public sealed partial class SqliteWikiContextSearchTests {
    [Theory]
    [InlineData("addresses", "address")]
    [InlineData("скелетон дашборда", "skeleton")]
    public async Task SearchAsync_IncludesConfiguredSearchTerm(string query, string expected) {
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, 10, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.True(result.Ready);
        Assert.Contains(expected, result.QueryTerms, StringComparer.Ordinal);
    }

    [Theory]
    [InlineData("", "")]
    [InlineData("HTTP запрос", "HTTP запрос")]
    [InlineData("обедЁж²М", "обедЁж²М обед Ёж² М")]
    [InlineData(@"Model\_/.-Meal2DTO.cs", @"Model\_/.-Meal2DTO.cs Model Meal2 DTO cs")]
    [InlineData(".aB.. cD/", ".aB.. cD/  a B  c D ")]
    public void ExpandSearchText_KeepsOriginalAndSplitsCaseAndSeparatorRuns(string text, string expected) =>
        Assert.Equal(expected, SqliteContextSearchReader.ExpandSearchText(text));

    [Theory]
    [InlineData(256)]
    [InlineData(257)]
    public void ExpandSearchText_HandlesMaximumBoundaryDensity(int count) {
        string text = string.Concat(Enumerable.Repeat("aB", count));
        string expanded = string.Concat(Enumerable.Repeat("a B", count));

        Assert.Equal($"{text} {expanded}", SqliteContextSearchReader.ExpandSearchText(text));
    }

    [Fact]
    public async Task SearchAsync_ReloadsPolicyByContentAndRecoversAfterInvalidEdit() {
        string policyPath = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        JsonNode policy = JsonNode.Parse(await File.ReadAllTextAsync(policyPath))!;
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        Task<WikiContextSearchResult> SearchAsync() =>
            reader.SearchAsync("samplequery", 10, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");
        policy["queryTermExpansions"]!["samplequery"] = new JsonArray("logs");
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        DateTime timestamp = File.GetLastWriteTimeUtc(policyPath);
        Assert.Contains("logs", (await SearchAsync()).QueryTerms, StringComparer.Ordinal);

        policy["queryTermExpansions"]!["samplequery"] = new JsonArray("usda");
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        File.SetLastWriteTimeUtc(policyPath, timestamp);
        WikiContextSearchResult updated = await SearchAsync();
        Assert.Contains("usda", updated.QueryTerms, StringComparer.Ordinal);
        Assert.DoesNotContain("logs", updated.QueryTerms, StringComparer.Ordinal);

        await File.WriteAllTextAsync(policyPath, "{");
        Assert.Equal("context-search-configuration-unavailable", (await SearchAsync()).UnavailableReason);
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        Assert.Contains("usda", (await SearchAsync()).QueryTerms, StringComparer.Ordinal);
    }

    [Theory]
    [InlineData("Где считается КБЖУ завтрака?", "nutrition", "meal", "calculator")]
    [InlineData("Посмотреть калорийность ужина", "nutrition", "meal", "calories")]
    [InlineData("Как продлить голодание?", "extend", "fasting", "продлить")]
    [InlineData("Продление голодания", "extend", "fasting", "продление")]
    public async Task SearchAsync_ExpandsMealAndFastingVocabulary(string query, string first, string second, string third) {
        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            query, 10, "Any", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.True(result.Ready);
        Assert.Contains(first, result.QueryTerms, StringComparer.Ordinal);
        Assert.Contains(second, result.QueryTerms, StringComparer.Ordinal);
        Assert.Contains(third, result.QueryTerms, StringComparer.Ordinal);
    }

    [Fact]
    public async Task SearchAsync_ShortAcronymsDoNotRecallUnrelatedWordPrefixes() {
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','framework','Area/Mapping.cs','framework','csharp','Mapping','EF mapping'),
                ('code','effective','Area/EffectiveFrom.cs','effective','csharp','EffectiveFrom','EffectiveFrom');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);

        WikiContextSearchResult result = await new SqliteContextSearchReader(_fixtureRoot).SearchAsync(
            "EF", 10, "Database", module: null, scopePaths: null, CancellationToken.None, "fixture-change-set");

        Assert.True(result.Ready);
        Assert.Equal("Area/Mapping.cs", Assert.Single(result.Candidates).Path);
    }

    [Fact]
    public async Task SearchBatchAsync_PreparesBoostsSeparatelyForEachQueryAndChangeType() {
        string policyPath = Path.Combine(_fixtureRoot, ".llm-wiki", "policies", "context-search-ranking.json");
        JsonNode policy = JsonNode.Parse(await File.ReadAllTextAsync(policyPath))!;
        policy["identityBoosts"] = JsonNode.Parse("""
            [{"id":"stock-identity","queryTerms":["stock","service"],"minimumMatches":2,
              "identityTerms":["stock"],"minimumIdentityMatches":1,"score":300,"identityScope":"file",
              "directOnly":true,"changeTypes":["Backend"],"excludedQueryTerms":["excluded"]}]
            """);
        policy["pathBoosts"] = JsonNode.Parse("""
            [{"id":"stock-path","queryTerms":["stock","service"],"minimumMatches":2,
              "pathPrefixes":["Tooling/"],"score":300,"directOnly":true,"excludedQueryTerms":["excluded"]}]
            """);
        await File.WriteAllTextAsync(policyPath, policy.ToJsonString());
        ExecuteBatchFixtureSql("""
            DELETE FROM context_search;
            DELETE FROM context_search_identity;
            INSERT INTO context_search VALUES
                ('code','stock','Tooling/Stock.cs','stock','csharp','Stock','stock service excluded');
            INSERT INTO context_search_identity(rowid,path,title) SELECT rowid,path,title FROM context_search;
            """);
        (string Query, int Limit, string ChangeType)[] requests = [
            ("stock service", 10, "Any"),
            ("stock", 10, "Backend"),
            ("stock service", 10, "Backend"),
            ("stock service excluded", 10, "Backend"),
            ("stock service", 10, "Frontend"),
            ("stock", 10, "Backend"),
        ];
        var reader = new SqliteContextSearchReader(_fixtureRoot);
        IReadOnlyList<WikiContextSearchResult> results = await reader.SearchBatchAsync(
            requests, CancellationToken.None, "fixture-change-set");
        (bool Identity, bool Path)[] expected = [(false, true), (false, false), (true, true), (false, false), (false, true), (false, false)];
        Assert.Equal(expected.Length, results.Count);
        for (int index = 0; index < results.Count; index++) {
            WikiContextSearchResult result = results[index];
            Assert.True(result.Ready);
            WikiContextSearchCandidate candidate = Assert.Single(result.Candidates);
            Assert.Multiple(
                () => Assert.Equal(expected[index].Identity, candidate.Reasons.Contains("ranking policy stock-identity", StringComparer.Ordinal)),
                () => Assert.Equal(expected[index].Path, candidate.Reasons.Contains("ranking policy stock-path", StringComparer.Ordinal)));
        }
    }
}
