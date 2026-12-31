using System.Buffers;
using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Development.Mcp.Protocol;
using Microsoft.Data.Sqlite;

namespace FoodDiary.Development.Mcp.Wiki;

internal sealed class SqliteModuleContractReader(
    string repositoryRoot, string? explicitSource = null, IReadOnlyList<string>? queryTerms = null, bool requestsTests = false) {
    private const int SeedLimit = 12;
    private const int LinkLimit = 6;
    private const int ConsumerLimit = 4;
    private const int AreaLimit = 12;
    private const int TestLimit = 2;
    private const int FocusedPathLimit = 8;
    private const int RequestedHandlerRank = 3;
    private static readonly StringComparer PathComparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
    private static readonly HashSet<string> ExternalRoots = [with(PathComparer), "FoodDiary.JobManager", "FoodDiary.ReadModel.Composition",
        "FoodDiary.Web.Api", "FoodDiary.Initializer", "FoodDiary.Presentation.Api", "FoodDiary.Infrastructure", "FoodDiary.Telegram.Bot"];
    private static readonly HashSet<string> ExcludedParts = [with(PathComparer), "", ".", "..", "tests", "Migrations", "obj", "bin"];
    private readonly HashSet<string> _terms = [with(queryTerms ?? [], StringComparer.OrdinalIgnoreCase)];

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
                DataSource = database,
                Mode = SqliteOpenMode.ReadOnly,
                Pooling = false,
                DefaultTimeout = 2,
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
            // Hash the complete source while reading links in the pinned SQLite
            // transaction. Join both operations before disposing it, then observe
            // results in order so a stale source takes precedence over bad edges.
            Task<string> hash = ReadIndexHashAsync(index, cancellationToken);
            Task<ModuleContractScope> links = ReadLinksAsync(command, seeds, cancellationToken);
            await Task.WhenAll(hash, links).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            cancellationToken.ThrowIfCancellationRequested();
            if (!string.Equals(projectedHash, await hash, StringComparison.Ordinal)) {
                return Unavailable("backend-contract-projection-stale");
            }
            return await links;
        } catch (SqliteException exception) {
            return Unavailable(FormattableString.Invariant($"sqlite-error-{exception.SqliteErrorCode}"));
        } catch (Exception exception) when (exception is IOException or UnauthorizedAccessException) {
            return Unavailable("backend-contract-source-unavailable");
        }
    }

    // Match normalizedTextHash in the Node writer. Re-read all bytes, even
    // when a same-length replacement retains its timestamp. Carry a trailing
    // CR into the next block so a split CRLF is still normalized exactly once.
    private static async Task<string> ReadIndexHashAsync(string index, CancellationToken cancellationToken) {
        const int blockSize = 128 * 1024;
        await using FileStream file = new(index, FileMode.Open, FileAccess.Read, FileShare.Read, 1,
            FileOptions.Asynchronous | FileOptions.SequentialScan);
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        byte[] buffer = ArrayPool<byte>.Shared.Rent(blockSize);
        int carry = 0;
        try {
            while (true) {
                int read = await file.ReadAsync(buffer.AsMemory(carry, blockSize - carry), cancellationToken);
                int length = carry + read;
                if (read == 0) {
                    hash.AppendData(buffer, 0, length);
                    break;
                }
                carry = buffer[length - 1] == '\r' ? 1 : 0;
                int start = 0;
                while (buffer.AsSpan(start, length - start).IndexOf("\r\n"u8) is int offset && offset >= 0) {
                    hash.AppendData(buffer, start, offset);
                    start += offset + 1;
                }
                hash.AppendData(buffer, start, length - carry - start);
                if (carry != 0) { buffer[0] = (byte)'\r'; }
            }
            return Convert.ToHexStringLower(hash.GetHashAndReset());
        } finally {
            ArrayPool<byte>.Shared.Return(buffer);
        }
    }

    private static ModuleContractScope Unavailable(string reason) => new(Ready: false, [], Truncated: false, 0, reason);

    internal static bool SupportsSeed(string path) => Area(path) is not null;

    private static string? Area(string path, bool declaration = false) {
        string[] parts = path.Split('/');
        if (parts.Length < 2 || !PathComparer.Equals(Path.GetExtension(path), ".cs") ||
            parts.Any(ExcludedParts.Contains)) { return null; }
        if (PathComparer.Equals(parts[0], "Modules") && parts.Length >= 4) {
            return !declaration || parts[2] is "Contracts" or "Service.Contracts" or "Access.Contracts" or "Domain.Contracts"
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
        // Distinguish missing contracts from partial evidence within a link.
        // Only fixed categories are exposed, at most once per response.
        SortedSet<string> limits = [with(StringComparer.Ordinal)];
        if (paths.Length > SeedLimit) { limits.Add("seeds"); }
        string[] seeds = [.. paths.Take(SeedLimit)];
        command.CommandText = "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'module_contract_edges';";
        if (await command.ExecuteScalarAsync(cancellationToken) is null) {
            return Unavailable("backend-contract-edges-missing");
        }
        int anchorIndex = explicitSource is null ? -1 : Array.IndexOf(seeds, explicitSource.Replace('\\', '/'));
        if (OperatingSystem.IsWindows() && anchorIndex >= 0) {
            seeds[anchorIndex] = await ResolveWindowsSeedAsync(command, seeds[anchorIndex], cancellationToken);
            command.Parameters.Clear();
        }
        string? anchor = anchorIndex >= 0 && seeds.Length > 1 ? seeds[anchorIndex] : null;

        Dictionary<string, Candidate> candidates = [with(StringComparer.Ordinal)];
        if (!await CollectCandidatesAsync(command, seeds, candidates, cancellationToken)) {
            return Unavailable("backend-contract-projection-invalid");
        }
        command.Parameters.Clear();
        command.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('files','typed_edges','symbols');";
        bool hasTypes = await command.ExecuteScalarAsync(cancellationToken) is 3L;
        if (hasTypes) {
            // A focused interface can start the same one-hop lookup as a
            // handler. An internal Application port is only a starting point,
            // never a cross-module contract in its own right.
            if (seeds.Length == 1 && seeds[0].StartsWith("Modules/", StringComparison.Ordinal) &&
                candidates.TryGetValue(Path.GetFileNameWithoutExtension(seeds[0]), out Candidate? entry) &&
                entry.IsPort && !entry.Conflicting && string.Equals(entry.Declaration, seeds[0], StringComparison.Ordinal) &&
                (entry.Owner is not null || string.Equals(seeds[0].Split('/')[2], "Application", StringComparison.Ordinal))) {
                entry.Origins.Add(seeds[0]);
            }
            await ReadImplementationsAsync(command, candidates.Values, cancellationToken);
            // Follow at most one hop through the contract owner's implementation.
            // Registrations and other references are not implementation evidence.
            ModuleContractBridge[] bridges = [.. candidates.Values
                .Where(c => !c.Conflicting && c.IsPort && c.Origins.Count != 0 && c.Implementations.Count == 1 &&
                    string.Equals(Area(c.Implementations.Min!), c.Owner ?? Area(c.Declaration), StringComparison.Ordinal) &&
                    c.Origins.Any(path => !string.Equals(path, c.Implementations.Min, StringComparison.Ordinal)))
                .Select(c => new ModuleContractBridge(seeds.First(path => c.Origins.Contains(path) &&
                    !string.Equals(path, c.Implementations.Min, StringComparison.Ordinal)), c.Symbol, c.Declaration, c.Implementations.Min!))
                .OrderBy(b => Array.IndexOf(seeds, b.SourcePath)).ThenBy(b => b.ServiceSymbol, StringComparer.Ordinal)
                .Take(LinkLimit + 1)];
            if (bridges.Length > LinkLimit) { limits.Add("bridges"); }
            if (bridges.Length > 0) {
                Dictionary<string, Candidate> indirect = [with(StringComparer.Ordinal)];
                string[] implementations = [.. bridges.Take(LinkLimit).Select(b => b.ImplementationPath).Distinct(StringComparer.Ordinal)];
                if (!await CollectCandidatesAsync(command, implementations, indirect, cancellationToken, fromImplementation: true)) {
                    return Unavailable("backend-contract-projection-invalid");
                }
                foreach (Candidate other in indirect.Values) {
                    if (other.Shared || !other.IsPort || other.Owner is null || other.Consumers.Count == 0 ||
                        (candidates.TryGetValue(other.Symbol, out Candidate? direct) && direct.Relevant(seeds))) { continue; }
                    ModuleContractBridge? via = bridges.FirstOrDefault(b => other.Origins.Contains(b.ImplementationPath) &&
                        string.Equals(Area(b.ImplementationPath), other.Owner, StringComparison.Ordinal));
                    if (via is null || string.Equals(other.Symbol, via.ServiceSymbol, StringComparison.Ordinal)) { continue; }
                    other.Via = via;
                    candidates[other.Symbol] = other;
                }
                await ReadImplementationsAsync(command, candidates.Values.Where(c => c.Via is not null), cancellationToken);
            }
        }

        bool broadSearch = explicitSource is null && seeds.Length > 1;
        static bool DirectOperation(Candidate c, string seed) =>
            c.IsOperation && !c.Shared && c.Via is null && (c.Consumers.ContainsKey(seed) || c.OwnerReferences.Contains(seed));
        bool NamedAnchor(Candidate c) => c.NamedReference ||
            ((c.IsIdentifier || c.IsOperation || c.IsModel) && _terms.Contains(c.Symbol)) ||
            c.Implementations.Any(IsNamedPath);
        bool IncidentalIdentifier(Candidate c) => c.IsIdentifier && !NamedAnchor(c) &&
            !seeds.Contains(c.Declaration, StringComparer.Ordinal) &&
            c.Consumers.Values.Distinct(StringComparer.Ordinal).Skip(ConsumerLimit).Any();
        Candidate[] matches = [.. candidates.Values.Where(c => c.Relevant(seeds))
            // A planned flow can reach many declarations. Keep the planned
            // file's own contracts and calls ahead of the downstream sample.
            .OrderByDescending(c => anchor is not null && string.Equals(c.Declaration, anchor, StringComparison.Ordinal))
            .ThenByDescending(c => anchor is not null && (DirectOperation(c, anchor) ||
                string.Equals(c.Via?.SourcePath, anchor, StringComparison.Ordinal)))
            .ThenByDescending(c => seeds.Contains(c.Declaration, StringComparer.Ordinal))
            .ThenByDescending(NamedAnchor)
            // An earlier search hit may reference enough value types to crowd
            // direct calls across modules out of the bounded contract list.
            .ThenByDescending(c => broadSearch && seeds.Any(seed => DirectOperation(c, seed)))
            // Reserve the bounded sample for more specific evidence across all
            // callers before spending a link on a widely shared identifier.
            .ThenBy(IncidentalIdentifier)
            .ThenBy(c => Array.FindIndex(seeds, path => string.Equals(path, c.Declaration, StringComparison.Ordinal) ||
                c.Consumers.ContainsKey(path) || c.OwnerReferences.Contains(path) || c.Origins.Contains(path) ||
                string.Equals(c.Via?.SourcePath, path, StringComparison.Ordinal)))
            .ThenBy(c => c.Priority)
            .ThenBy(c => c.Via is not null)
            .ThenByDescending(c => c.IsOperation && c.Owner is not null && _terms.Contains(c.Owner))
            .ThenBy(c => c.Consumers.Count)
            .ThenBy(c => c.Symbol, StringComparer.Ordinal)];
        if (matches.Length > LinkLimit) { limits.Add("links"); }
        if (matches.Length > LinkLimit && broadSearch) {
            // A shared port can be the first match for several handlers. Pick
            // a different operation for each caller before filling spare slots.
            List<Candidate> priority = [.. matches.Where(c =>
                seeds.Contains(c.Declaration, StringComparer.Ordinal) || NamedAnchor(c))];
            foreach (string seed in seeds) {
                // A common access port may rank early because a previous seed
                // also calls it. Prefer the current caller's specific operation
                // when its consumers fit in the sample. Keep shared ports as fallback.
                Candidate? next = matches.Where(c => DirectOperation(c, seed) && !priority.Contains(c))
                    .OrderBy(c => c.Consumers.Count > ConsumerLimit).FirstOrDefault();
                if (next is not null) {
                    priority.Add(next);
                }
            }
            matches = [.. priority.Concat(matches).Distinct()];
        }
        string[] additionalSymbols = [.. matches.Skip(LinkLimit).Where(c => !IncidentalIdentifier(c))
            .Take(LinkLimit).Select(c => c.Symbol)];
        List<ModuleContractLink> links = [];
        HashSet<string> sampledTests = [with(StringComparer.Ordinal)];
        HashSet<string> sampledConsumers = [with(StringComparer.Ordinal)];
        // A test query often names both the port and a caller. Extra lexical
        // hits should not shrink that port's test sample to two paths. Spend
        // the focused budget once, never for an ambiguous or shared symbol.
        Candidate[] requested = requestsTests
            ? [.. matches.Where(c => !c.Shared && c.IsOperation && _terms.Contains(c.Symbol)).Take(2)]
            : [];
        foreach (Candidate candidate in matches.Take(LinkLimit)) {
            cancellationToken.ThrowIfCancellationRequested();
            bool focused = !candidate.Shared && seeds.Length == 1 &&
                string.Equals(seeds[0], candidate.Declaration, StringComparison.Ordinal);
            int limit = focused && candidate.IsPort ? FocusedPathLimit : ConsumerLimit;
            string[] consumers = SelectConsumers(candidate, seeds, limit, sampledConsumers);
            sampledConsumers.UnionWith(consumers);
            string[] ownerReferences = SamplePaths([.. candidate.OwnerReferences.OrderByDescending(IsNamedPath)],
                [.. seeds.Where(candidate.OwnerReferences.Contains)], limit);
            string[] areas = [.. consumers.Select(path => candidate.Consumers[path]).Distinct(StringComparer.Ordinal)];
            string[] allAreas = [.. areas.Concat(candidate.Consumers.Values.Order(StringComparer.Ordinal)).Distinct(StringComparer.Ordinal)];
            // A single declaration has ten test slots. Commands and DTOs can
            // afford the same sample as ports because only ports collect
            // implementations and owner references. Keep broad queries small.
            Dictionary<string, int> testRanks = [with(StringComparer.Ordinal)];
            string[] handlerTests = await ReadHandlerTestsAsync(command, candidate, seeds,
                consumers, ownerReferences, testRanks, cancellationToken);
            // Keep the foreign caller and the owning handler represented in
            // the two test slots. Owner paths never enter consumer counts.
            string[] testAreas = candidate.OwnerReferences.Count > 0
                ? [.. areas.Take(1), candidate.Owner!, .. areas.Skip(1)]
                : areas;
            bool focusedTests = focused || (requested.Length == 1 && ReferenceEquals(requested[0], candidate));
            string[] tests = SampleTests(candidate.Tests, testAreas, focusedTests ? FocusedPathLimit : TestLimit, testRanks, sampledTests);
            int handlerTestLimit = focusedTests
                ? Math.Min(FocusedPathLimit, FocusedPathLimit + TestLimit - tests.Length)
                : TestLimit;
            if (candidate.Implementations.Count > limit) { limits.Add("implementations"); }
            if (candidate.Consumers.Count > limit) { limits.Add("consumers"); }
            if (candidate.OwnerReferences.Count > limit) { limits.Add("owner-references"); }
            if (candidate.Tests.Count > tests.Length) { limits.Add("tests"); }
            if (handlerTests.Length > handlerTestLimit) { limits.Add("handler-tests"); }
            links.Add(new ModuleContractLink(candidate.Shared ? "Shared" : candidate.Owner!, candidate.Symbol,
                candidate.Declaration, consumers, tests, candidate.Consumers.Count,
                allAreas.Length, candidate.Tests.Count,
                SampleTests(handlerTests, testAreas, handlerTestLimit, testRanks, sampledTests), handlerTests.Length, [.. allAreas.Take(AreaLimit)],
                hasTypes ? SampleImplementations(candidate, seeds, limit) : null, candidate.Implementations.Count, candidate.Via,
                ownerReferences.Length > 0 ? ownerReferences : null, candidate.OwnerReferences.Count));
        }
        ModuleTransactionCall[]? calls = null;
        if (hasTypes && links.Count != 0) {
            calls = await ReadTransactionsAsync(command, seeds, links, cancellationToken);
            if (calls.Length > LinkLimit) {
                limits.Add("transaction-calls");
                calls = calls[..LinkLimit];
            }
        }
        GeneratedClientReference[]? clients = hasTypes
            ? await ReadGeneratedClientsAsync(command, candidates.Values, seeds, cancellationToken)
            : null;
        if (clients is { Length: > ConsumerLimit }) {
            limits.Add("generated-clients");
            clients = clients[..ConsumerLimit];
        }
        return new ModuleContractScope(Ready: true, links, Truncated: limits.Count > 0,
            candidates.Values.Count(c => c.Conflicting), MatchingContracts: matches.Length, TransactionCalls: calls,
            GeneratedClientReferences: clients) {
            AdditionalContractSymbols = additionalSymbols.Length > 0 ? additionalSymbols : null,
            TruncationReasons = limits.Count > 0 ? [.. limits] : null,
        };
    }

    private static async Task<bool> CollectCandidatesAsync(
        SqliteCommand command, string[] seeds, Dictionary<string, Candidate> candidates, CancellationToken cancellationToken,
        bool fromImplementation = false) {
        // Use the indexed endpoints in both directions. Read every definition for a
        // matched symbol, including references via secondary (ambiguous) declarations.
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$seeds", JsonSerializer.Serialize(seeds));
        command.Parameters.AddWithValue("$indirect", fromImplementation);
        command.CommandText = """
            WITH seeds AS (SELECT value FROM json_each($seeds)),
            matches AS (
                SELECT symbol FROM module_contract_edges WHERE consumer IN seeds AND is_test = 0
                    AND (NOT $indirect OR symbol GLOB 'I[A-Z]*')
                    AND NOT (coalesce(declaration, '') LIKE 'Shared/%' AND symbol IN
                        ('ICommand','ICommandHandler','IQuery','IQueryHandler','IRequest','IRequestHandler','ISender','IUserRequest'))
                UNION
                SELECT symbol FROM module_contract_edges WHERE declaration IN seeds AND NOT $indirect
            )
            SELECT symbol, declaration, consumer, is_test, definition_count
            FROM module_contract_edges WHERE symbol IN matches
            -- An incremental refresh can retain edges in a different physical
            -- order. Choose the same first declaration for ambiguity accounting.
            ORDER BY symbol, declaration;
            """;
        await using (SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken)) {
            while (await reader.ReadAsync(cancellationToken)) {
                cancellationToken.ThrowIfCancellationRequested();
                if (reader.IsDBNull(0) || reader.IsDBNull(1) || reader.IsDBNull(2) || reader.IsDBNull(3) || reader.IsDBNull(4)) {
                    return false;
                }
                string symbol = reader.GetString(0);
                string declaration = reader.GetString(1);
                if (!candidates.TryGetValue(symbol, out Candidate? candidate)) {
                    candidate = new Candidate(symbol, declaration);
                    candidates.Add(symbol, candidate);
                }
                candidate.Conflicting |= reader.GetInt32(4) != 1 ||
                    !string.Equals(declaration, candidate.Declaration, StringComparison.Ordinal);
                candidate.HasGeneratedModel |= declaration.Contains("/Api/Generated/Model/", StringComparison.Ordinal);
                string path = reader.GetString(2);
                if (reader.GetBoolean(3)) {
                    candidate.Tests.Add(path);
                } else if (candidate.Owner is not null && Area(path) is { } area) {
                    if (seeds.Contains(path, StringComparer.Ordinal) && !candidate.Shared &&
                        (fromImplementation || path.EndsWith("Handler.cs", StringComparison.Ordinal) || path.EndsWith("Service.cs", StringComparison.Ordinal)) &&
                        (candidate.IsPort || path.EndsWith('/' + symbol + "Handler.cs", StringComparison.Ordinal))) {
                        candidate.Origins.Add(path);
                    }
                    // Keep local uses separate from the cross-module consumer counts.
                    if (!string.Equals(area, candidate.Owner, StringComparison.Ordinal)) {
                        candidate.Consumers.TryAdd(path, area);
                    } else if (candidate.IsOwnerReference(path)) {
                        candidate.OwnerReferences.Add(path);
                    }
                    // A named implementation is a useful anchor, even when it lives with the declaration.
                    candidate.NamedReference |= candidate.IsPort &&
                        seeds.Contains(path, StringComparer.Ordinal) &&
                        Path.GetFileNameWithoutExtension(path).EndsWith(symbol[1..], StringComparison.Ordinal);
                }
            }
        }
        return true;
    }

    // A generated client and a server often declare different types with the
    // same name. Keep the ambiguity. Show only client-side use sites backed
    // by an import of the indexed model namespace, outside generated code.
    private static async Task<GeneratedClientReference[]?> ReadGeneratedClientsAsync(
        SqliteCommand command, IEnumerable<Candidate> candidates, string[] seeds, CancellationToken cancellationToken) {
        string[] models = [.. candidates.Where(c => c.Conflicting && c.HasGeneratedModel).Select(c => c.Symbol)];
        if (models.Length == 0) { return null; }
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$models", JsonSerializer.Serialize(models));
        command.Parameters.AddWithValue("$seeds", JsonSerializer.Serialize(seeds));
        command.Parameters.AddWithValue("$limit", ConsumerLimit + 1);
        command.CommandText = """
            WITH pairs AS (
                SELECT symbol, consumer,
                    max(CASE WHEN declaration GLOB 'Modules/*/Presentation/*/' || symbol || '.cs' THEN declaration END) AS server,
                    max(CASE WHEN declaration GLOB '*/Api/Generated/Model/' || symbol || '.cs' THEN declaration END) AS model
                FROM module_contract_edges
                WHERE symbol IN (SELECT value FROM json_each($models))
                    AND is_test=0 AND definition_count=2 AND consumer NOT GLOB '*/Generated/*'
                GROUP BY symbol, consumer
                HAVING count(DISTINCT declaration)=2
            )
            SELECT DISTINCT p.symbol, p.server, p.model, p.consumer FROM pairs p
            CROSS JOIN files model ON model.path=p.model
            CROSS JOIN typed_edges ns ON ns.file_id=model.id AND ns.kind='declared-namespace'
            CROSS JOIN files caller ON caller.path=p.consumer
            CROSS JOIN typed_edges i ON i.file_id=caller.id AND i.kind='namespace-import' AND i.target=ns.target
            CROSS JOIN files server ON server.path=p.server
            CROSS JOIN typed_edges s ON s.file_id=server.id AND s.kind='declared-namespace'
            WHERE substr(p.consumer,1,instr(p.consumer,'/'))=substr(p.model,1,instr(p.model,'/'))
                AND NOT EXISTS (
                    SELECT 1 FROM typed_edges other
                    WHERE other.file_id=caller.id AND other.kind='namespace-import' AND other.target=s.target)
            ORDER BY (SELECT min(key) FROM json_each($seeds) WHERE value=p.consumer) NULLS LAST,
                (SELECT min(key) FROM json_each($seeds) WHERE value IN (p.model,p.server)) NULLS LAST,
                p.symbol, p.consumer LIMIT $limit;
            """;
        List<GeneratedClientReference> references = [];
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) {
            if (SupportsSeed(reader.GetString(3))) {
                references.Add(new GeneratedClientReference(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3)));
            }
        }
        return [.. references];
    }

    private static async Task ReadImplementationsAsync(
        SqliteCommand command, IEnumerable<Candidate> candidates, CancellationToken cancellationToken) {
        var ports = candidates.Where(c => c.IsPort && (c.Owner is not null || c.Origins.Count > 0) && !c.Conflicting)
            .ToDictionary(c => c.Symbol, StringComparer.Ordinal);
        if (ports.Count == 0) { return; }
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$ports", JsonSerializer.Serialize(ports.Keys));
        command.CommandText = """
            SELECT DISTINCT m.symbol, m.consumer FROM module_contract_edges m
            CROSS JOIN files f ON f.path=m.consumer
            CROSS JOIN typed_edges t ON t.file_id=f.id AND t.kind='type-inheritance' AND t.target=m.symbol
            WHERE m.symbol IN (SELECT value FROM json_each($ports)) AND m.is_test=0 AND m.definition_count=1
                -- Base lists can span multiple lines. An interface extending
                -- another interface is a consumer, not an implementation.
                AND (SELECT s.kind FROM symbols s
                     WHERE s.file_id=t.file_id AND s.line<=t.line
                       AND s.kind IN ('class','record','struct','record struct','interface')
                     ORDER BY s.line DESC, s.kind='interface' DESC LIMIT 1) <> 'interface';
            """;
        await using SqliteDataReader rows = await command.ExecuteReaderAsync(cancellationToken);
        while (await rows.ReadAsync(cancellationToken)) {
            string path = rows.GetString(1);
            if (SupportsSeed(path)) { ports[rows.GetString(0)].Implementations.Add(path); }
        }
    }

    private static async Task<ModuleTransactionCall[]> ReadTransactionsAsync(
        SqliteCommand command, string[] seeds, List<ModuleContractLink> links, CancellationToken cancellationToken) {
        IEnumerable<string> paths = seeds.Concat(links.Where(l => l.Via is not null).Select(l => l.Via!.ImplementationPath))
            .Concat(links.SelectMany(l => l.ImplementationPaths ?? [])).Distinct(StringComparer.Ordinal);
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$paths", JsonSerializer.Serialize(paths));
        command.Parameters.AddWithValue("$limit", LinkLimit + 1);
        command.CommandText = """
            SELECT f.path, t.target, t.line FROM json_each($paths) p
            CROSS JOIN files f ON f.path=p.value CROSS JOIN typed_edges t ON t.file_id=f.id
            WHERE t.kind='method-call' AND t.target IN ('UseTransactionAsync','BeginTransactionAsync','ExecuteInTransactionAsync','RequireTransaction')
            ORDER BY p.key, t.line, t.target LIMIT $limit;
            """;
        List<ModuleTransactionCall> result = [];
        await using SqliteDataReader rows = await command.ExecuteReaderAsync(cancellationToken);
        while (await rows.ReadAsync(cancellationToken)) {
            result.Add(new ModuleTransactionCall(rows.GetString(0), rows.GetString(1), rows.GetInt32(2)));
        }
        return [.. result];
    }

    private sealed class Candidate(string symbol, string declaration) {
        public string Symbol { get; } = symbol;
        public string Declaration { get; } = declaration;
        public string? Owner { get; } = Area(declaration, declaration: true);
        public bool Shared { get; } = declaration.StartsWith("Shared/", StringComparison.Ordinal);
        public bool Conflicting { get; set; }
        public bool HasGeneratedModel { get; set; }
        public bool NamedReference { get; set; }
        public bool IsPort { get; } = ModuleContractLink.IsPortSymbol(symbol);
        public bool IsIdentifier { get; } = ModuleContractLink.IsIdentifier(symbol);
        public bool IsModel { get; } = ModuleContractLink.IsModuleModel(declaration);
        private bool IsMessage { get; } = symbol.EndsWith("Command", StringComparison.Ordinal) ||
            symbol.EndsWith("Query", StringComparison.Ordinal);
        public bool IsOperation => IsPort || (IsMessage && OwnerReferences.Count > 0);
        public HashSet<string> Origins { get; } = [with(StringComparer.Ordinal)];
        public SortedSet<string> Implementations { get; } = [with(StringComparer.Ordinal)];
        public ModuleContractBridge? Via { get; set; }
        public Dictionary<string, string> Consumers { get; } = [with(StringComparer.Ordinal)];
        public SortedSet<string> OwnerReferences { get; } = [with(StringComparer.Ordinal)];
        public HashSet<string> Tests { get; } = [with(StringComparer.Ordinal)];
        public int Priority => Symbol switch {
            _ when IsIdentifier => 3,
            _ when Shared => 2,
            _ when IsOperation || Origins.Count > 0 => 0,
            _ => 1,
        };

        public bool IsOwnerReference(string path) {
            if (Shared) { return false; }
            if (IsPort || IsModel) {
                return !path.EndsWith("ModuleRegistration.cs", StringComparison.Ordinal) &&
                    !path.EndsWith("/DependencyInjection.cs", StringComparison.Ordinal);
            }
            // Only an indexed edge from the owner's matching handler can
            // promote a command or query ahead of indirect dependencies.
            return IsMessage && path.EndsWith('/' + Symbol + "Handler.cs", StringComparison.Ordinal) &&
                path.StartsWith($"Modules/{Owner}/Application/", StringComparison.Ordinal);
        }

        public bool Relevant(string[] seeds) {
            if (Conflicting || Owner is null || Consumers.Count == 0) { return false; }
            if (seeds.Contains(Declaration, StringComparer.Ordinal)) { return true; }
            // A model can connect an owner-side query or repository to a
            // foreign reader even if the model is not itself a ranked seed.
            return NamedReference || Origins.Count > 0 || Via is not null || seeds.Any(Consumers.ContainsKey) ||
                (IsModel && seeds.Any(OwnerReferences.Contains)) ||
                (seeds.Length > 0 && OwnerReferences.Contains(seeds[0]));
        }
    }

    private bool IsNamedPath(string path) {
        // Only a full compound filename stem counts. Generic terms such as
        // "reader" must not pin every Reader.cs in a large sample.
        ReadOnlySpan<char> stem = Path.GetFileNameWithoutExtension(path.AsSpan());
        return _terms.Count > 0 && stem.Length > 1 && stem[1..].ContainsAnyInRange('A', 'Z') &&
            _terms.GetAlternateLookup<ReadOnlySpan<char>>().Contains(stem);
    }

    private bool MatchesTestSubject(string path) {
        if (!requestsTests || _terms.Count == 0) { return false; }
        ReadOnlySpan<char> stem = Path.GetFileNameWithoutExtension(path.AsSpan());
        if (!stem.EndsWith("Tests", StringComparison.Ordinal)) { return false; }
        ReadOnlySpan<char> subject = stem[..^"Tests".Length];
        if (subject.EndsWith("Integration", StringComparison.Ordinal)) {
            subject = subject[..^"Integration".Length];
        }
        // Never promote a generic token such as "service". Accept either
        // the compound subject or every word of its camel-case expansion.
        if (subject.Length < 2 || !subject[1..].ContainsAnyInRange('A', 'Z')) { return false; }
        if (_terms.GetAlternateLookup<ReadOnlySpan<char>>().Contains(subject)) { return true; }
        string[] words = SqliteContextSearchReader.ExpandSearchText(subject.ToString()).Split(' ');
        return words.Length >= 3 && words.Skip(1).All(_terms.Contains);
    }

    private string[] SelectConsumers(Candidate candidate, string[] seeds, int limit, HashSet<string> sampled) {
        Dictionary<string, string> consumers = candidate.Consumers;
        string[] ordered = [.. consumers.Keys.OrderByDescending(IsNamedPath)
            .ThenByDescending(path => _terms.Contains(consumers[path]))
            .ThenByDescending(candidate.Implementations.Contains)
            .ThenBy(path => path.EndsWith("Registration.cs", StringComparison.Ordinal) ||
                path.EndsWith("/DependencyInjection.cs", StringComparison.Ordinal))
            .ThenBy(sampled.Contains)
            .ThenByDescending(path => _terms.Contains(consumers[path]) && path.EndsWith("Handler.cs", StringComparison.Ordinal))
            .ThenBy(path => path, StringComparer.Ordinal)];
        return SamplePaths(ordered, [.. seeds.Where(consumers.ContainsKey)], limit, path => consumers[path]);
    }

    private string[] SampleImplementations(Candidate candidate, string[] seeds, int limit) {
        string[] ordered = [.. candidate.Implementations.OrderByDescending(IsNamedPath)
            .ThenByDescending(path => Area(path) is { } area && _terms.Contains(area))];
        return SamplePaths(ordered, [.. seeds.Where(candidate.Implementations.Contains)], limit, path => Area(path));
    }

    private string[] SamplePaths(string[] ordered, string[] seeds, int limit, Func<string, string?>? area = null) {
        if (ordered.Length == 0) { return []; }
        // Keep the anchor first. A named caller can follow four incidental
        // search hits or share its module with another requested caller.
        string[] selected = [.. seeds.Take(1).Concat(ordered.TakeWhile(IsNamedPath)).Concat(seeds)
            .Distinct(StringComparer.Ordinal).Take(limit)];
        IEnumerable<string> areas = area is null ? [] : selected.Concat(ordered).DistinctBy(area, StringComparer.Ordinal);
        return [.. selected.Concat(areas).Concat(ordered).Distinct(StringComparer.Ordinal).Take(limit)];
    }

    // Two contracts often point at the same test suite. Preserve evidence for the
    // actual seed handler and use spare slots for distinct consumers and tests.
    private string[] SampleTests(IEnumerable<string> tests, string[] areas, int limit,
        Dictionary<string, int> testRanks, HashSet<string> sampled) {
        int AreaRank(string path) => Array.FindIndex(areas, area =>
            path.StartsWith($"Modules/{area}/tests/", StringComparison.Ordinal) ||
            path.Contains($"/{area}.Tests/", StringComparison.Ordinal));

        (string Path, int Area, int Rank)[] ordered = [.. tests
            .Select(path => (Path: path, Area: AreaRank(path), Rank: testRanks.GetValueOrDefault(path)))
            .OrderByDescending(item => IsNamedPath(item.Path))
            .ThenByDescending(item => MatchesTestSubject(item.Path))
            .ThenByDescending(item => item.Rank == RequestedHandlerRank)
            .ThenBy(item => item.Path.StartsWith("Tooling/tests/", StringComparison.Ordinal))
            .ThenByDescending(item => item.Rank)
            .ThenBy(item => item.Area < 0)
            .ThenBy(item => sampled.Contains(item.Path))
            .ThenBy(item => item.Area)
            .ThenBy(item => item.Path, StringComparer.Ordinal)];
        // A named integration suite may live outside every consumer area.
        string[] result = [.. ordered.TakeWhile(item => IsNamedPath(item.Path))
            .Concat(ordered.Where(item => item.Area >= 0 || item.Rank > 0)
                .DistinctBy(item => item.Area)).Concat(ordered)
            .Select(item => item.Path).Distinct(StringComparer.Ordinal).Take(limit)];
        sampled.UnionWith(result);
        return result;
    }

    private async Task<string[]> ReadHandlerTestsAsync(
        SqliteCommand command, Candidate candidate, string[] seeds, string[] consumers, string[] ownerReferences,
        Dictionary<string, int> testRanks, CancellationToken cancellationToken) {
        // Rank actual test-to-handler edges, including tests outside the caller's
        // module. Keep all handlers in the join so counts remain unsampled.
        int HandlerRank(string path) {
            if (seeds.Contains(path, StringComparer.Ordinal)) { return RequestedHandlerRank; }
            if (!consumers.Contains(path, StringComparer.Ordinal) && !ownerReferences.Contains(path, StringComparer.Ordinal)) { return 0; }
            if (IsNamedPath(path)) { return RequestedHandlerRank; }
            return candidate.Consumers.TryGetValue(path, out string? area) && _terms.Contains(area) ? 2 : 1;
        }
        var handlers = candidate.Consumers.Keys.Concat(candidate.OwnerReferences).Concat(candidate.Origins)
            .Where(path => path.EndsWith("Handler.cs", StringComparison.Ordinal)).Distinct(StringComparer.Ordinal)
            .ToDictionary(path => path, HandlerRank, StringComparer.Ordinal);
        if (handlers.Count == 0) { return []; }
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$handlers", JsonSerializer.Serialize(handlers));
        command.CommandText = """
            SELECT edge.consumer, MAX(handler.value)
            FROM json_each($handlers) handler
            CROSS JOIN module_contract_edges edge ON edge.declaration = handler.key
            WHERE edge.is_test = 1 AND edge.definition_count = 1
                AND substr(edge.declaration, -length(edge.symbol) - 4) = '/' || edge.symbol || '.cs'
            GROUP BY edge.consumer;
            """;
        List<string> tests = [];
        await using SqliteDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) {
            string path = reader.GetString(0);
            int rank = reader.GetInt32(1);
            if (rank > 0) { testRanks.Add(path, rank); }
            if (!candidate.Tests.Contains(path)) { tests.Add(path); }
        }
        return [.. tests];
    }
}
