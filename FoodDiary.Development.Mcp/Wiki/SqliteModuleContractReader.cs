using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Development.Mcp.Protocol;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Wiki;

internal sealed class SqliteModuleContractReader(string repositoryRoot) {
    private const int SeedLimit = 12;
    private const int LinkLimit = 6;
    private const int ConsumerLimit = 4;
    private const int TestLimit = 2;

    public async Task<ModuleContractScope> ReadAsync(
        IReadOnlyList<string> seedPaths, string expectedFingerprint, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        string[] seeds = [.. seedPaths.Select(path => path.Replace('\\', '/'))
            .Where(path => Module(path) is not null)
            .Distinct(StringComparer.Ordinal).Take(SeedLimit + 1)];
        string database = Path.Combine(repositoryRoot, ".artifacts", "llm-wiki", "code-graph", "code-graph.sqlite");
        string index = Path.Combine(repositoryRoot, ".llm-wiki", "generated", "backend-contract-index.json");
        if (!File.Exists(database)) { return Unavailable("database-missing"); }
        if (!File.Exists(index)) { return Unavailable("backend-contract-projection-missing"); }
        try {
            await using SqliteConnection connection = new(new SqliteConnectionStringBuilder {
                DataSource = database, Mode = SqliteOpenMode.ReadOnly, Pooling = false, DefaultTimeout = 2,
            }.ToString());
            await connection.OpenAsync(cancellationToken);
            await using SqliteTransaction transaction = connection.BeginTransaction(deferred: true);
            await using SqliteCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = "SELECT value FROM metadata WHERE key = 'change_set_fingerprint';";
            if (string.IsNullOrWhiteSpace(expectedFingerprint) ||
                !string.Equals(await command.ExecuteScalarAsync(cancellationToken) as string, expectedFingerprint, StringComparison.Ordinal)) {
                return Unavailable("snapshot-mismatch");
            }
            command.CommandText = "SELECT value FROM metadata WHERE key = 'query_source:contracts';";
            if (await command.ExecuteScalarAsync(cancellationToken) is not string { Length: > 0 } projectedHash) {
                return Unavailable("backend-contract-projection-missing");
            }
            // Mirror normalizedTextHash in code-graph.mjs. Keep the usual LF file on the byte path.
            byte[] bytes = await File.ReadAllBytesAsync(index, cancellationToken);
            if (bytes.AsSpan().IndexOf("\r\n"u8) >= 0) {
                bytes = Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(bytes).Replace("\r\n", "\n", StringComparison.Ordinal));
            }
            if (!string.Equals(projectedHash, Convert.ToHexStringLower(SHA256.HashData(bytes)), StringComparison.Ordinal)) {
                return Unavailable("backend-contract-projection-stale");
            }
            return await ReadLinksAsync(command, seeds, cancellationToken);
        } catch (SqliteException exception) {
            return Unavailable(FormattableString.Invariant($"sqlite-error-{exception.SqliteErrorCode}"));
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException) {
            return Unavailable("backend-contract-source-unavailable");
        }
    }

    private static ModuleContractScope Unavailable(string reason) => new(Ready: false, [], Truncated: false, 0, reason);

    private static string? Module(string path, bool declaration = false) {
        string[] parts = path.Split('/');
        if (parts.Length < 4 || parts[0] is not "Modules" || !path.EndsWith(".cs", StringComparison.Ordinal) ||
            parts.Any(part => part is "" or "." or ".." or "tests")) { return null; }
        return !declaration || parts[2] is "Contracts" or "Service.Contracts" or "Domain.Contracts"
            or "Presentation.Contracts" or "Application.Abstractions" ? parts[1] : null;
    }

    private static async Task<ModuleContractScope> ReadLinksAsync(
        SqliteCommand command, string[] paths, CancellationToken cancellationToken) {
        bool truncated = paths.Length > SeedLimit;
        var seeds = paths.Take(SeedLimit).ToHashSet(StringComparer.Ordinal);
        // Select a symbol only via exact source paths. Validate all of its declarations before
        // using sibling consumer/test rows, including when a seed is a secondary definition.
        command.Parameters.AddWithValue("$seeds", JsonSerializer.Serialize(seeds));
        command.CommandText = """
            WITH seeds AS (SELECT value FROM json_each($seeds)),
            edges AS MATERIALIZED (
                SELECT json_extract(payload_json, '$.contract') symbol,
                       json_extract(payload_json, '$.definitionPaths') definitions,
                       json_extract(payload_json, '$.definitionPaths[0]') declaration,
                       json_extract(payload_json, '$.consumerPath') consumer,
                       json_extract(payload_json, '$.isTest') test
                FROM query_documents WHERE category = 'contracts' AND record_kind = 'consumer'
            ),
            matches AS (
                SELECT symbol FROM edges
                WHERE (test = 0 AND consumer IN seeds) OR declaration IN seeds
                   OR (json_array_length(definitions) > 1 AND EXISTS (
                       SELECT 1 FROM json_each(definitions) WHERE value IN seeds))
            )
            SELECT symbol, declaration, consumer, test, json_array_length(definitions)
            FROM edges WHERE symbol IN matches ORDER BY symbol, consumer;
            """;
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
        List<ModuleContractLink> links = [];
        int ambiguous = 0;
        string? symbol = null;
        string? declaration = null;
        bool conflicting = false;
        HashSet<string> consumers = [with(StringComparer.Ordinal)];
        HashSet<string> tests = [with(StringComparer.Ordinal)];
        while (await reader.ReadAsync(cancellationToken)) {
            cancellationToken.ThrowIfCancellationRequested();
            if (reader.IsDBNull(1) || reader.IsDBNull(2) || reader.IsDBNull(3) || reader.IsDBNull(4)) {
                return Unavailable("backend-contract-projection-invalid");
            }
            string current = reader.GetString(0);
            string definition = reader.GetString(1);
            if (!string.Equals(symbol, current, StringComparison.Ordinal)) {
                AddLink();
                symbol = current;
                declaration = definition;
                conflicting = false;
                consumers.Clear();
                tests.Clear();
            }
            conflicting |= reader.GetInt32(4) != 1 || !string.Equals(definition, declaration, StringComparison.Ordinal);
            string path = reader.GetString(2);
            if (reader.GetBoolean(3)) {
                tests.Add(path);
            } else if (Module(path) is { } consumer && !string.Equals(consumer, Module(definition), StringComparison.Ordinal)) {
                consumers.Add(path);
            }
        }
        AddLink();
        return new ModuleContractScope(Ready: true, links, truncated, ambiguous);

        void AddLink() {
            if (symbol is null || declaration is null) { return; }
            if (conflicting) { ambiguous++; return; }
            if (Module(declaration, declaration: true) is not { } owner || consumers.Count == 0 ||
                (!seeds.Contains(declaration) && !consumers.Overlaps(seeds))) { return; }
            if (links.Count == LinkLimit) { truncated = true; return; }
            truncated |= consumers.Count > ConsumerLimit || tests.Count > TestLimit;
            string[] selected = [.. consumers.OrderByDescending(seeds.Contains).ThenBy(path => path, StringComparer.Ordinal).Take(ConsumerLimit)];
            string[] scopes = [.. selected.Select(path => $"Modules/{Module(path)}/tests/")];
            string[] examples = [.. tests.OrderBy(path => scopes.TakeWhile(prefix => !path.StartsWith(prefix, StringComparison.Ordinal)).Count())
                .ThenBy(path => path, StringComparer.Ordinal).Take(TestLimit)];
            links.Add(new ModuleContractLink(owner, symbol, declaration, selected, examples));
        }
    }
}
