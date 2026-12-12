using System.Globalization;
using System.Text.Json;
using FoodDiary.Development.Mcp.Protocol;
using FoodDiary.Development.Mcp.Wiki;
using Microsoft.Data.Sqlite;

namespace LlmWiki.SqliteReader;

public static class ContextSearchReader {
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static string Search(
        string repositoryRoot, string query, int limit, string changeType,
        string? module, string[] scopePaths, string expectedFingerprint, bool allowBackendOnly = false) {
        var reader = new SqliteContextSearchReader(repositoryRoot);
        WikiContextSearchResult result = reader.SearchAsync(query, limit, changeType, module, scopePaths,
            CancellationToken.None, expectedFingerprint, allowBackendOnly).GetAwaiter().GetResult();
        WikiContextSearchCandidate? first = result.Candidates.Count > 0 ? result.Candidates[0] : null;
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource = Path.Combine(repositoryRoot, ".artifacts", "llm-wiki", "code-graph", "code-graph.sqlite"),
            Mode = SqliteOpenMode.ReadOnly,
            Pooling = false,
        }.ToString());
        if (result.Ready) {
            connection.Open();
        }
        var features = new Dictionary<string, object>(StringComparer.Ordinal);
        if (result.Candidates.Count > 0) {
            var candidates = result.Candidates.ToDictionary(
                candidate => (candidate.Path, candidate.RecordType));
            using SqliteCommand command = connection.CreateCommand();
            command.CommandTimeout = 2;
            string[] paths = [.. result.Candidates.Select(candidate => candidate.Path).Distinct(StringComparer.Ordinal)];
            string[] parameters = [.. paths.Select((_, index) => "$path" + index.ToString(CultureInfo.InvariantCulture))];
            command.CommandText = $"""
                SELECT f.path, f.record_type, s.record_key, s.source_path, s.title,
                    f.layer, f.module, f.role, f.is_test, f.extension
                FROM context_search_features f JOIN context_search s ON s.rowid = f.context_rowid
                WHERE f.path IN ({string.Join(", ", parameters)})
                    AND (SELECT value FROM metadata WHERE key = 'context_search_fingerprint') = $projection
                    AND (SELECT value FROM metadata WHERE key = 'change_set_fingerprint') = $snapshot
                ORDER BY f.context_rowid;
                """;
            command.Parameters.AddWithValue("$projection", result.Fingerprint!);
            command.Parameters.AddWithValue("$snapshot", result.ChangeSetFingerprint!);
            for (int index = 0; index < paths.Length; index++) {
                command.Parameters.AddWithValue(parameters[index], paths[index]);
            }
            // Older projections store the public key directly. The new index is
            // needed only for the bounded set of winning catalogue entries.
            using SqliteCommand catalog = connection.CreateCommand();
            catalog.CommandTimeout = 2;
            catalog.CommandText = "SELECT record_key FROM query_documents WHERE search_key = $key";
            SqliteParameter searchKey = catalog.Parameters.Add("$key", SqliteType.Text);
            using SqliteDataReader rows = command.ExecuteReader();
            while (rows.Read()) {
                string path = rows.GetString(0);
                string recordKey = rows.GetString(2);
                if (features.ContainsKey(path) || !candidates.TryGetValue((path, rows.GetString(1)), out WikiContextSearchCandidate? candidate)
                    || !string.Equals(recordKey, candidate.SearchKey, StringComparison.Ordinal)) {
                    continue;
                }
                string title = rows.GetString(4);
                if (string.Equals(candidate.RecordType, "query-document", StringComparison.Ordinal) && recordKey.StartsWith("@catalog:", StringComparison.Ordinal)) {
                    searchKey.Value = recordKey;
                    recordKey = catalog.ExecuteScalar() as string
                        ?? throw new InvalidDataException("Missing search catalogue key. Rebuild the code graph.");
                    title = SqliteContextSearchReader.ExpandSearchText(recordKey);
                }
                features[path] = new {
                    candidate.Rank, candidate.Path, candidate.RecordType, candidate.Category,
                    candidate.Score, candidate.LexicalRank, candidate.Reasons, candidate.ScoreMargin,
                    candidate.Confidence, candidate.Ambiguous, candidate.AmbiguityReason,
                    candidate.SameNameCandidateCount,
                    recordKey, sourcePath = rows.GetString(3), title,
                    layer = rows.GetString(5), module = rows.GetString(6), role = rows.GetString(7),
                    isTest = rows.GetInt32(8) != 0, extension = rows.GetString(9),
                };
            }
            if (features.Count != result.Candidates.Count) {
                throw new InvalidDataException("Context projection changed or candidate features are missing. Retry the search.");
            }
        }
        return JsonSerializer.Serialize(new {
            result.Ready, result.IndexedDocuments, result.Fingerprint, result.UpdatedAtUtc,
            result.ChangeSetFingerprint, result.GitHead, result.Fresh, result.QueryTerms,
            result.UnavailableReason,
            reader = result.Reader,
            durationMs = result.QueryDurationMilliseconds,
            records = result.Candidates.Select(candidate => features[candidate.Path]),
            rankingSummary = new {
                confidence = first?.Confidence ?? "none",
                ambiguous = first?.Ambiguous ?? false,
                ambiguityReason = first?.AmbiguityReason,
                topScoreMargin = first?.ScoreMargin,
                sameNameCandidateCount = first?.SameNameCandidateCount ?? 0,
            },
        }, JsonOptions);
    }
}
