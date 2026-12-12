using System.Text.Json;
using FoodDiary.Development.Mcp.Protocol;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Wiki;

// Only direct Roslyn base-type edges establish a marker. References in handler
// bodies, names ending in "Command" and HTTP idempotency do not establish one.
internal sealed class SqliteWriteGuaranteeReader(string repositoryRoot) {
    private const int TestLimit = 8;

    public async Task<BackendWriteGuarantees> ReadAsync(JsonElement trace, string expectedFingerprint, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (trace.ValueKind != JsonValueKind.Object || Text(trace, "requestResolution") is "ambiguous") {
            return BackendWriteGuarantees.Unknown("ambiguous-trace");
        }
        if (Text(trace, "status") is "no-match") {
            return BackendWriteGuarantees.Unknown("no-match");
        }
        JsonElement[] candidates = [.. GetDeclarations(trace).Take(2)];
        if (candidates.Length != 1) {
            return BackendWriteGuarantees.Unknown(candidates.Length == 0 ? "missing-declaration" : "ambiguous-declaration");
        }
        string? name = Text(candidates[0], "name") ?? Text(trace, "request");
        string? path = Text(candidates[0], "path");
        if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(path)) {
            return BackendWriteGuarantees.Unknown("missing-declaration");
        }

        string database = Path.Combine(repositoryRoot, ".artifacts", "llm-wiki", "code-graph", "code-graph.sqlite");
        if (!File.Exists(database)) { return BackendWriteGuarantees.Unknown("database-missing"); }
        try {
            await using SqliteConnection connection = new(new SqliteConnectionStringBuilder {
                DataSource = database, Mode = SqliteOpenMode.ReadOnly, Pooling = false, DefaultTimeout = 2,
            }.ToString());
            await connection.OpenAsync(cancellationToken);
            await using SqliteTransaction transaction = connection.BeginTransaction(deferred: true);
            await using SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = "SELECT value FROM metadata WHERE key = 'change_set_fingerprint';";
            if (!string.Equals(await command.ExecuteScalarAsync(cancellationToken) as string, expectedFingerprint, StringComparison.Ordinal)) {
                return BackendWriteGuarantees.Unknown("snapshot-mismatch");
            }
            return await ReadDeclarationAsync(command, name, path, cancellationToken);
        } catch (SqliteException exception) {
            return BackendWriteGuarantees.Unknown(FormattableString.Invariant($"sqlite-error-{exception.SqliteErrorCode}"));
        }
    }

    private static IEnumerable<JsonElement> GetDeclarations(JsonElement trace) {
        if (trace.TryGetProperty("requestDefinition", out JsonElement definition)) {
            if (definition.ValueKind == JsonValueKind.Object) { yield return definition; }
            yield break;
        }
        if (trace.TryGetProperty("symbols", out JsonElement symbols) && symbols.ValueKind == JsonValueKind.Array) {
            foreach (JsonElement symbol in symbols.EnumerateArray()) {
                if (Text(symbol, "kind") is "record" or "class" or "record struct" or "struct" &&
                    Text(symbol, "path") is { } path && path.EndsWith(".cs", StringComparison.Ordinal) &&
                    !path.Contains("/tests/", StringComparison.OrdinalIgnoreCase)) {
                    yield return symbol;
                }
            }
        }
    }

    private static string? Text(JsonElement item, string key) =>
        item.ValueKind == JsonValueKind.Object && item.TryGetProperty(key, out JsonElement value) &&
        value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static async Task<BackendWriteGuarantees> ReadDeclarationAsync(
        SqliteCommand command, string name, string path, CancellationToken cancellationToken) {
        bool handler = name.EndsWith("Handler", StringComparison.Ordinal);
        string request = handler ? name[..^"Handler".Length] : name;
        command.Parameters.AddWithValue("$request", request);
        command.Parameters.AddWithValue("$path", path);
        command.Parameters.AddWithValue("$handler", handler);
        // Validate the conventional handler name with a mediator edge. A simple
        // request name must be unique before associating name-only test links.
        command.CommandText = """
            WITH declarations AS (
                SELECT s.file_id, s.line, f.path FROM symbols s JOIN files f ON f.id=s.file_id
                WHERE s.name=$request COLLATE NOCASE AND s.name=$request
                  AND s.kind IN ('class','record','struct','record struct')
                  AND f.path LIKE 'Modules/%.cs' AND f.path NOT LIKE '%/tests/%'
                LIMIT 2
            )
            SELECT d.path, d.line, e.target FROM declarations d
            LEFT JOIN typed_edges e ON e.file_id=d.file_id AND e.kind='type-inheritance'
              AND e.line>=d.line AND NOT EXISTS (
                SELECT 1 FROM symbols next WHERE next.file_id=d.file_id
                  AND next.kind IN ('class','record','struct','record struct','interface')
                  AND next.line>d.line AND next.line<=e.line)
            WHERE (SELECT count(*) FROM declarations)=1 AND (
                ($handler=0 AND d.path=$path) OR ($handler=1 AND EXISTS (
                   SELECT 1 FROM files h JOIN typed_edges edge ON edge.file_id=h.id
                   WHERE h.path=$path AND edge.kind='mediator-handler' AND edge.target=$request)))
            ORDER BY e.line, e.target LIMIT 17;
            """;
        string declaration;
        int line;
        List<string> markers = [];
        await using (SqliteDataReader rows = await command.ExecuteReaderAsync(cancellationToken)) {
            if (!await rows.ReadAsync(cancellationToken)) {
                return BackendWriteGuarantees.Unknown("missing-or-ambiguous-request");
            }
            declaration = rows.GetString(0);
            line = rows.GetInt32(1);
            do {
                if (rows.IsDBNull(2)) { continue; }
                if (markers.Count == 16) { return BackendWriteGuarantees.Unknown("marker-limit"); }
                string marker = rows.GetString(2).Split('<')[0].Trim();
                markers.Add(marker);
            } while (await rows.ReadAsync(cancellationToken));
        }
        (string owner, string replay, string? reason) = Classify(markers);
        List<WriteTestLink> tests = await ReadTestsAsync(command, cancellationToken);
        return new BackendWriteGuarantees(request, declaration, line, markers, owner, replay,
            [.. tests.Take(TestLimit)], tests.Count > TestLimit, reason);
    }

    private static (string Owner, string Replay, string? Reason) Classify(List<string> markers) {
        bool atomic = markers.Contains("IAtomicCommand") || markers.Contains("IIdempotentAtomicCommand");
        bool transactional = atomic || markers.Contains("ICommand") || markers.Contains("ITransactionalCommand");
        bool ambient = markers.Contains("IRequiresTransaction");
        bool staged = markers.Contains("IStagedCommand");
        bool independent = markers.Contains("IIndependentlyCommittedRequest");
        bool query = markers.Contains("IQuery");
        if (new[] { transactional, ambient, staged, independent, query }.Count(static value => value) > 1) {
            return ("unknown", "unknown", "conflicting-markers");
        }
        if (atomic) {
            return ("atomic-command-executor", markers.Contains("IIdempotentAtomicCommand")
                ? "durable-receipt-when-operation-present" : "no-pipeline-receipt", null);
        }
        if (transactional) { return ("outer-command-pipeline", "no-pipeline-receipt", null); }
        if (ambient) { return ("caller-transaction", "caller-defined", null); }
        if (staged) { return ("caller-save", "caller-defined", null); }
        if (independent) { return ("independent-commits", "unknown", "request-specific-replay"); }
        if (query) { return ("not-applicable", "not-applicable", null); }
        return ("unknown", "unknown", "no-declared-write-policy");
    }

    private static async Task<List<WriteTestLink>> ReadTestsAsync(SqliteCommand command, CancellationToken cancellationToken) {
        command.Parameters.AddWithValue("$limit", TestLimit + 1);
        command.CommandText = """
            WITH evidence AS (
                SELECT e.file_id, e.line, 0 priority FROM typed_edges e
                WHERE e.kind='write-guarantee' AND e.target=$request COLLATE NOCASE AND e.target=$request
                UNION ALL
                SELECT t.file_id, NULL, 1 FROM file_tokens t
                WHERE t.token=$request COLLATE NOCASE AND t.token=$request
                  AND NOT EXISTS (SELECT 1 FROM typed_edges e
                      WHERE e.file_id=t.file_id AND e.kind='write-guarantee' AND e.target=$request)
            )
            SELECT f.path, e.line FROM evidence e JOIN files f ON f.id=e.file_id
            WHERE f.path LIKE '%/tests/%.cs'
            ORDER BY e.priority, f.path LIKE '%.IntegrationTests/%' DESC, f.path, e.line LIMIT $limit;
            """;
        List<WriteTestLink> tests = [];
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) {
            tests.Add(reader.IsDBNull(1)
                ? new WriteTestLink(reader.GetString(0), Line: null, "symbol-reference")
                : new WriteTestLink(reader.GetString(0), reader.GetInt32(1), "write-guarantee"));
        }
        return tests;
    }
}
