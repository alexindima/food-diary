using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Development.Mcp.Protocol;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Wiki;

internal sealed class SqliteModuleContractReader(string repositoryRoot, string? explicitSource = null) {
    private const int SeedLimit = 12;
    private const int LinkLimit = 6;
    private const int ConsumerLimit = 4;
    private const int AreaLimit = 12;
    private const int TestLimit = 2;
    private static readonly StringComparer PathComparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
    private static readonly HashSet<string> ExternalRoots = [with(PathComparer), "FoodDiary.JobManager", "FoodDiary.ReadModel.Composition",
        "FoodDiary.Web.Api", "FoodDiary.Initializer", "FoodDiary.Presentation.Api", "FoodDiary.Infrastructure"];
    private static readonly HashSet<string> ExcludedParts = [with(PathComparer), "", ".", "..", "tests", "Migrations", "obj", "bin"];

    public async Task<ModuleContractScope> ReadAsync(
        IReadOnlyList<string> seedPaths, string expectedFingerprint, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        string[] seeds = [.. seedPaths.Select(path => path.Replace('\\', '/'))
            .Where(SupportsSeed)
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

    internal static bool SupportsSeed(string path) => Area(path) is not null;

    private static string? Area(string path, bool declaration = false) {
        string[] parts = path.Split('/');
        if (parts.Length < 2 || !PathComparer.Equals(Path.GetExtension(path), ".cs") ||
            parts.Any(ExcludedParts.Contains)) { return null; }
        if (PathComparer.Equals(parts[0], "Modules") && parts.Length >= 4) {
            return !declaration || parts[2] is "Contracts" or "Service.Contracts" or "Domain.Contracts"
                or "Presentation.Contracts" or "Application.Abstractions" ? parts[1] : null;
        }
        if (PathComparer.Equals(parts[0], "Shared") && parts.Length >= 3) {
            return !declaration || parts[1].EndsWith(".Contracts", StringComparison.Ordinal) ? parts[1] : null;
        }
        return !declaration && ExternalRoots.Contains(parts[0]) ? parts[0] : null;
    }

    private static async Task<string> ResolveWindowsSeedAsync(
        SqliteCommand command, string path, CancellationToken cancellationToken) {
        // These two projections have NOCASE path indexes. Preserve exact
        // matching on the edge table, even when two spellings differ only by case.
        command.Parameters.AddWithValue("$path", path);
        command.CommandText = """
            SELECT path FROM query_documents WHERE category = 'contracts' AND path = $path COLLATE NOCASE
            UNION
            SELECT path FROM compiled_index_records
            WHERE index_name = 'csharp-symbols' AND record_kind = 'symbol' AND path = $path COLLATE NOCASE
            LIMIT 2;
            """;
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken)) { return path; }
        string indexed = reader.GetString(0);
        return await reader.ReadAsync(cancellationToken) ? path : indexed;
    }

    private async Task<ModuleContractScope> ReadLinksAsync(
        SqliteCommand command, string[] paths, CancellationToken cancellationToken) {
        bool truncated = paths.Length > SeedLimit;
        string[] seeds = [.. paths.Take(SeedLimit)];
        command.CommandText = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'module_contract_edges';";
        if (await command.ExecuteScalarAsync(cancellationToken) is null) {
            return Unavailable("backend-contract-edges-missing");
        }
        if (OperatingSystem.IsWindows() && explicitSource is not null &&
            Array.IndexOf(seeds, explicitSource.Replace('\\', '/')) is int index && index >= 0) {
            seeds[index] = await ResolveWindowsSeedAsync(command, seeds[index], cancellationToken);
            command.Parameters.Clear();
        }

        // Use the indexed endpoints in both directions. Read every definition for a
        // matched symbol, including references via secondary (ambiguous) declarations.
        command.Parameters.AddWithValue("$seeds", JsonSerializer.Serialize(seeds));
        command.CommandText = """
            WITH seeds AS (SELECT value FROM json_each($seeds)),
            matches AS (
                SELECT symbol FROM module_contract_edges WHERE consumer IN seeds AND is_test = 0
                UNION
                SELECT symbol FROM module_contract_edges WHERE declaration IN seeds
            )
            SELECT symbol, declaration, consumer, is_test, definition_count
            FROM module_contract_edges WHERE symbol IN matches;
            """;
        Dictionary<string, Candidate> candidates = [with(StringComparer.Ordinal)];
        await using (SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken)) {
            while (await reader.ReadAsync(cancellationToken)) {
                cancellationToken.ThrowIfCancellationRequested();
                if (reader.IsDBNull(0) || reader.IsDBNull(1) || reader.IsDBNull(2) || reader.IsDBNull(3) || reader.IsDBNull(4)) {
                    return Unavailable("backend-contract-projection-invalid");
                }
                string symbol = reader.GetString(0);
                string declaration = reader.GetString(1);
                if (!candidates.TryGetValue(symbol, out Candidate? candidate)) {
                    candidate = new Candidate(symbol, declaration);
                    candidates.Add(symbol, candidate);
                }
                candidate.Conflicting |= reader.GetInt32(4) != 1 ||
                    !string.Equals(declaration, candidate.Declaration, StringComparison.Ordinal);
                string path = reader.GetString(2);
                if (reader.GetBoolean(3)) {
                    candidate.Tests.Add(path);
                } else if (candidate.Owner is not null && Area(path) is { } area) {
                    // A named implementation is a useful anchor, even when it
                    // lives with the declaration. Only show external consumers.
                    candidate.NamedReference |= symbol.Length > 2 && symbol[0] == 'I' && char.IsUpper(symbol[1]) &&
                        seeds.Contains(path, StringComparer.Ordinal) &&
                        Path.GetFileNameWithoutExtension(path).EndsWith(symbol[1..], StringComparison.Ordinal);
                    if (!string.Equals(area, candidate.Owner, StringComparison.Ordinal)) { candidate.Consumers.TryAdd(path, area); }
                }
            }
        }

        Candidate[] matches = [.. candidates.Values.Where(c => c.Relevant(seeds))
            .OrderByDescending(c => seeds.Contains(c.Declaration, StringComparer.Ordinal))
            .ThenByDescending(c => c.NamedReference)
            .ThenBy(c => Array.FindIndex(seeds, path => string.Equals(path, c.Declaration, StringComparison.Ordinal) ||
                c.Consumers.ContainsKey(path)))
            .ThenBy(c => c.Priority)
            .ThenBy(c => c.Consumers.Count)
            .ThenBy(c => c.Symbol, StringComparer.Ordinal)];
        truncated |= matches.Length > LinkLimit;
        List<ModuleContractLink> links = [];
        foreach (Candidate candidate in matches.Take(LinkLimit)) {
            cancellationToken.ThrowIfCancellationRequested();
            string[] consumers = SelectConsumers(candidate.Consumers, seeds);
            string[] areas = [.. consumers.Select(path => candidate.Consumers[path]).Distinct(StringComparer.Ordinal)];
            string[] allAreas = [.. areas.Concat(candidate.Consumers.Values.Order(StringComparer.Ordinal)).Distinct(StringComparer.Ordinal)];
            string[] tests = SampleTests(candidate.Tests, areas);
            string[] handlerTests = await ReadHandlerTestsAsync(command, candidate.Consumers.Keys, candidate.Tests, cancellationToken);
            truncated |= candidate.Consumers.Count > ConsumerLimit || candidate.Tests.Count > TestLimit || handlerTests.Length > TestLimit;
            links.Add(new ModuleContractLink(candidate.Shared ? "Shared" : candidate.Owner!, candidate.Symbol,
                candidate.Declaration, consumers, tests, candidate.Consumers.Count,
                allAreas.Length, candidate.Tests.Count,
                SampleTests(handlerTests, areas), handlerTests.Length, [.. allAreas.Take(AreaLimit)]));
        }
        return new ModuleContractScope(Ready: true, links, truncated,
            candidates.Values.Count(c => c.Conflicting), MatchingContracts: matches.Length);
    }

    private sealed class Candidate(string symbol, string declaration) {
        public string Symbol { get; } = symbol;
        public string Declaration { get; } = declaration;
        public string? Owner { get; } = Area(declaration, declaration: true);
        public bool Shared { get; } = declaration.StartsWith("Shared/", StringComparison.Ordinal);
        public bool Conflicting { get; set; }
        public bool NamedReference { get; set; }
        public Dictionary<string, string> Consumers { get; } = [with(StringComparer.Ordinal)];
        public HashSet<string> Tests { get; } = [with(StringComparer.Ordinal)];
        public int Priority => Symbol switch {
            _ when Symbol.EndsWith("Id", StringComparison.Ordinal) => 2,
            _ when Shared => 1,
            _ => 0,
        };

        public bool Relevant(string[] seeds) {
            if (Conflicting || Owner is null || Consumers.Count == 0) { return false; }
            if (seeds.Contains(Declaration, StringComparer.Ordinal)) { return true; }
            // Generic dispatch contracts should appear only when explicitly explored.
            if (Shared && Symbol is "ICommand" or "ICommandHandler" or "IQuery" or "IQueryHandler"
                or "IRequest" or "IRequestHandler" or "ISender" or "IUserRequest") { return false; }
            return NamedReference || seeds.Any(Consumers.ContainsKey);
        }
    }

    private static string[] SelectConsumers(Dictionary<string, string> consumers, string[] seeds) {
        IEnumerable<string> ordered = consumers.Keys.Order(StringComparer.Ordinal);
        HashSet<string> seen = [with(StringComparer.Ordinal)];
        List<string> selected = [.. seeds.Where(consumers.ContainsKey).Take(ConsumerLimit)];
        foreach (string seed in selected) { seen.Add(consumers[seed]); }
        foreach (string path in ordered) {
            if (selected.Count == ConsumerLimit) { break; }
            if (seen.Add(consumers[path])) { selected.Add(path); }
        }
        return [.. selected.Concat(ordered).Distinct(StringComparer.Ordinal).Take(ConsumerLimit)];
    }

    private static string[] SampleTests(IEnumerable<string> tests, string[] areas) =>
        [.. tests.OrderBy(path => path.StartsWith("Tooling/tests/", StringComparison.Ordinal))
            .ThenBy(path => areas.TakeWhile(area => !path.StartsWith($"Modules/{area}/tests/", StringComparison.Ordinal) &&
                !path.Contains($"/{area}.Tests/", StringComparison.Ordinal)).Count())
            .ThenBy(path => path, StringComparer.Ordinal).Take(TestLimit)];

    private static async Task<string[]> ReadHandlerTestsAsync(
        SqliteCommand command, IEnumerable<string> consumers, HashSet<string> direct, CancellationToken cancellationToken) {
        string[] handlers = [.. consumers.Where(path => path.EndsWith("Handler.cs", StringComparison.Ordinal))];
        if (handlers.Length == 0) { return []; }
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$handlers", JsonSerializer.Serialize(handlers));
        command.CommandText = """
            SELECT DISTINCT edge.consumer
            FROM module_contract_edges edge
            WHERE edge.declaration IN (SELECT value FROM json_each($handlers))
                AND edge.is_test = 1 AND edge.definition_count = 1
                AND substr(edge.declaration, -length(edge.symbol) - 4) = '/' || edge.symbol || '.cs';
            """;
        List<string> tests = [];
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) {
            string path = reader.GetString(0);
            if (!direct.Contains(path)) { tests.Add(path); }
        }
        return [.. tests];
    }
}
