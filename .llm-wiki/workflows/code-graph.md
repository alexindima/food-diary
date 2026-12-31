---
id: workflow-code-graph
title: Local Code Intelligence Graph
kind: workflow
status: current
summary: Query an incremental SQLite symbol and consumer graph as the primary Development MCP code-context route without replacing governed Wiki evidence or committed project knowledge.
sources:
  - .llm-wiki/tools/LlmWiki.SqliteReader/CompiledIndexReader.cs
  - .llm-wiki/tools/LlmWiki.SqliteReader/LlmWiki.SqliteReader.csproj
  - .llm-wiki/tools/code-graph-path-layout.mjs
  - .llm-wiki/tools/roslyn-extractor/LlmWiki.RoslynExtractor.csproj
  - .llm-wiki/tools/roslyn-extractor/ReadyToRun.props
  - .llm-wiki/tools/typescript-extractor.mjs
  - .llm-wiki/tools/Test-LlmWikiTypeScriptExtractor.ps1
  - FoodDiary.Development.Mcp/ChangeSets/ChangeSetSnapshotService.cs
  - Tooling/tests/FoodDiary.Development.Mcp.Tests/ChangeSetSnapshotServiceTests.cs
  - .llm-wiki/tools/roslyn-extractor/Program.cs
  - .llm-wiki/tools/Test-LlmWikiRoslynExtractor.ps1
  - .llm-wiki/tools/code-graph.mjs
  - .llm-wiki/tools/code-graph-checkpoint.mjs
  - FoodDiary.Development.Mcp/Wiki/PowerShellWikiCommandExecutor.cs
  - Tooling/tests/FoodDiary.Development.Mcp.Tests/PowerShellWikiCommandExecutorTests.cs
  - .llm-wiki/tools/code-graph-dotnet-runtime.mjs
  - .llm-wiki/tools/code-graph-dotnet-runtime.test.mjs
  - Tooling/tests/FoodDiary.Development.Mcp.Tests/SqliteWikiContextSearchTests.Batch.cs
  - Tooling/tests/FoodDiary.Development.Mcp.Tests/SqliteWikiContextSearchTests.CandidateHydration.cs
  - .llm-wiki/tools/code-graph-inputs.mjs
  - .llm-wiki/tools/code-graph-inputs.test.mjs
  - .llm-wiki/tools/code-graph-maintenance.mjs
  - .llm-wiki/tools/code-graph-context-projection.mjs
  - .llm-wiki/tools/code-graph-context-projection.test.mjs
  - .llm-wiki/tools/code-graph-index-query.mjs
  - .llm-wiki/tools/code-graph-index-query.test.mjs
  - .llm-wiki/tools/code-graph-standalone-cache.mjs
  - .llm-wiki/tools/code-graph-database-path.mjs
  - .llm-wiki/tools/code-graph-standalone-cache.test.mjs
  - .llm-wiki/tools/read-standalone-index.mjs
  - .llm-wiki/tools/Read-LlmWikiCompiledIndex.ps1
  - .llm-wiki/tools/LlmWikiStandaloneIndex.ps1
  - .llm-wiki/tools/LlmWiki.SqliteReader/StandaloneIndexReader.cs
  - .llm-wiki/tools/Test-LlmWikiStandaloneIndexRead.ps1
  - .llm-wiki/tools/code-graph-standalone-fixture.mjs
  - .llm-wiki/tools/code-graph-identity.mjs
  - .llm-wiki/tools/code-graph-query-terms.mjs
  - .llm-wiki/tools/code-graph-performance.test.mjs
  - .llm-wiki/tools/Manage-LlmWikiCodeGraph.ps1
  - .llm-wiki/tools/Get-LlmWikiGraphResearch.ps1
  - .llm-wiki/tools/Get-LlmWikiGraphTestPlan.ps1
  - .llm-wiki/tools/Test-LlmWikiCodeGraph.ps1
  - .llm-wiki/tools/Test-LlmWikiSqliteColdCheckout.ps1
  - .llm-wiki/tools/Get-LlmWikiCompiledIndexMigration.ps1
  - .llm-wiki/tools/Measure-LlmWikiStandaloneIndexRoutes.ps1
  - .llm-wiki/tools/Test-LlmWikiStandaloneIndexRoutes.ps1
  - .llm-wiki/tools/Build-LlmWikiInProcessSqliteReader.ps1
  - .llm-wiki/tools/LlmWikiInProcessSqlite.ps1
  - .llm-wiki/tools/LlmWiki.SqliteReader/DomainDataReader.cs
  - .llm-wiki/tools/Test-LlmWikiDomainDataQueries.ps1
  - .llm-wiki/tools/Find-LlmWikiContext.ps1
  - .llm-wiki/tools/Get-LlmWikiDiffContext.ps1
  - .llm-wiki/tools/Get-LlmWikiTaskBrief.ps1
  - .llm-wiki/tools/Get-LlmWikiChangePacket.ps1
  - .llm-wiki/tools/Manage-LlmWikiImpactSimulation.ps1
  - .llm-wiki/tools/Test-LlmWikiImpactSimulationQueries.ps1
  - .llm-wiki/tools/Find-LlmWikiBackendContract.ps1
  - .llm-wiki/tools/Test-LlmWikiCompiledIndexQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiDiffContextQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiTaskBriefQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiBackendContractQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiContextRanking.ps1
  - .llm-wiki/tools/Test-LlmWikiContextRankingPolicy.ps1
  - .llm-wiki/tools/Test-LlmWikiContextOperations.ps1
  - .llm-wiki/policies/context-search-ranking.json
  - .llm-wiki/evals/context-search.json
  - .llm-wiki/evals/context-search-holdout.json
  - .llm-wiki/evals/context-search-generalization.json
  - .llm-wiki/evals/context-search-mail-regression.json
  - .llm-wiki/evals/context-search-validation.json
  - .llm-wiki/evals/context-search-probe.json
  - .llm-wiki/evals/context-search-probe-2.json
  - .llm-wiki/evals/context-search-probe-3.json
  - .llm-wiki/evals/context-search-probe-4.json
  - .llm-wiki/evals/context-search-probe-5.json
  - .llm-wiki/evals/context-search-probe-6.json
  - .llm-wiki/evals/context-search-probe-7.json
  - .llm-wiki/evals/context-search-holdout-100.json
  - .llm-wiki/evals/context-search-unseen-20260826.json
  - .llm-wiki/evals/context-search-postfix-control-30.json
  - .llm-wiki/evals/context-search-posttune-control-30.json
  - .llm-wiki/evals/development-context-bundles.json
  - .llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1
  - .llm-wiki/tools/Test-LlmWikiSqlContextEvaluation.ps1
  - .llm-wiki/tools/LlmWikiCorpusEvaluation.ps1
  - .llm-wiki/tools/Measure-LlmWikiRuntimeContextEvaluation.ps1
  - .llm-wiki/tools/Test-LlmWikiCorpusEvaluation.ps1
  - .llm-wiki/tools/Test-LlmWikiDevelopmentContextEvaluation.ps1
  - FoodDiary.Development.Mcp/Wiki/SqliteWikiContextSearch.cs
  - FoodDiary.Development.Mcp/Wiki/SqliteFlowScopeReader.cs
  - FoodDiary.Development.Mcp/Wiki/SqliteModuleContractReader.cs
  - FoodDiary.Development.Mcp/Protocol/ModuleContractLink.cs
  - FoodDiary.Development.Mcp/Protocol/ModuleContractScope.cs
  - FoodDiary.Development.Mcp/Protocol/GeneratedClientReference.cs
  - .llm-wiki/evals/development-context-flow-coverage.json
  - FoodDiary.Development.Mcp/Wiki/SqliteContextSearchReader.cs
  - .llm-wiki/tools/LlmWiki.SqliteReader/ContextSearchReader.cs
  - FoodDiary.Development.Mcp/Wiki/WikiContextSearchEvaluationRunner.cs
  - FoodDiary.Development.Mcp/Wiki/DevelopmentContextEvaluationRunner.cs
  - FoodDiary.Development.Mcp/Wiki/ContextRoutingTelemetryStore.cs
  - docs/adr/0013-read-only-sqlite-context-search-in-development-mcp.md
  - docs/adr/0014-sql-first-development-context-with-json-fallback.md
  - .llm-wiki/tools/Measure-LlmWikiCodeGraph.ps1
  - .llm-wiki/wiki.ps1
---

# Local Code Intelligence Graph

Development MCP flow requests use one source-name anchor and a read-only batch
for related handlers, clients, and optional tests, then follow at most two graph
hops with bounded fan-out. Common framework types cannot expand the scope.
The resulting `flowScope` distinguishes indexed relationship leads, missing
stages, and truncation. Its coverage assessment is separate from successful
brief/test-plan assembly and never certifies a complete execution chain.

All twelve standalone index commands read a consistent SQLite transaction and
compare the published JSON source hash before and after the query. They use an
existing in-process reader build for ASCII queries; Node retains ECMAScript
Unicode folding and exact module-inventory serialization. A standalone read
does not compile a missing .NET reader or prepare a complete repository clone.
If no database exists, it also skips loading the existing .NET reader.

When the shared projection is missing, stale or unreadable, the same Node writer
builds an isolated SQLite cache of only the requested published source. Its key
includes source content, projector code and Node runtime. Publication is atomic,
concurrent equivalent writers reuse the same generation, and corrupt derived
caches are quarantined separately from the shared graph. Each index retains its
current generation and one predecessor when old files are not busy. Source
changes during preparation reject publication. Cache preparation uses one
captured source for the content address, projection and initial query validation,
then rereads and hashes the source after the SQL query before publication. Cache
reuse preserves the same two full source reads. The existing isolated recovery
path remains available if the lightweight reader cannot prepare its projection.
This validates the projection against its published source; `-CheckFreshness`
and `verify` still establish generation and repository-source freshness.

Standalone projection updates retain equal record payloads and section metadata.
Sections with at least 256 records leave gaps between new ordinal keys.
An insertion can reuse a gap and keep later rows in place. Readers order by
ordinal without assuming consecutive keys. The writer removes obsolete keys
and sections within the same transaction. Response order,
counts, schema versions and literal substring query semantics remain unchanged.

Every incremental build hashes dirty source paths even when size and modification time match cached metadata. Unchanged clean paths retain the metadata fast path. Repeated same-size edits to an already dirty file are covered in an isolated snapshot regression. `graph-build -BackendOnlyRefresh` prepares backend navigation without TypeScript prerequisites.

Development MCP hashes up to four changed files concurrently for larger
snapshots. It still reads every changed file and combines the digests in the
same ordinal path order as the Node writer, including missing rename sources.
Full Git checks already queued when a scan starts can share its successful
result within that MCP process. A later request, changed HEAD or new watcher
generation requires another scan. An interrupted scan invalidates the old
snapshot before pending changes can be cleared.

The TypeScript extractor indexes computed and numeric method names by their
bounded source spelling without evaluating the expressions.

The graph writer runs the Git HEAD and status queries concurrently for each
snapshot. During the first scan it also reads the previous file metadata
from SQLite. Large local Windows updates can start `git ls-files --cached`
with the scan. Only an ordinary checkout with the same Git index file
identity, size and timestamps can use that list. A replacement, missing
index, alternate Git paths or a linked worktree causes a fresh listing
after the scan. Untracked names still come from the complete status output.
For up to 64 candidate files, an incremental refresh keeps existing file
identities and writes only the changed tokens, references and typed edges.
An edge can change its evidence, confidence or target identity without moving.
Symbol comparison preserves duplicate declarations and their order. Forced
builds and larger batches retain the bulk replacement path.
Once all source reads finish, the final Git scan overlaps the SQLite row
counts and ownership check. The writer waits for both checks before committing.
A changed worktree rolls back the projection and any ownership repairs
together. The profile times for these two checks overlap.

If the worktree changes during a build, the writer rolls back and checks for
a stable snapshot under the lock. That check supplies the initial snapshot
for one retry. The retry enumerates Git paths again, including new files,
documentation and project ownership inputs, and repeats the final check.
Each snapshot hashes changed files in ordinal path order. Only missing
files get the deletion marker.

Concurrent discovery calls on one MCP process can read a new SQLite publication
before the active refresh command exits. A change in the committed fingerprint
prompts a fresh Git check and a separate search for that caller. Independent
searches can finish in either order.
Each caller checks freshness again before returning its navigation results.
Across sessions an implicit Node refresh can validate a committed WAL snapshot
on first contention and again after the shared lock clears. A miss still requires
the writer lock and another validation. Reuse requires matching worktree and
HEAD fingerprints, a complete TypeScript projection and dense search mirrors
matching the document count published in the graph transaction. This prevents
reuse after all three mirrors lose the same trailing row.
The dependency file must also match the publication recorded in SQLite after
ownership validation. An interrupted publication therefore needs a full check.
The normal CLI build still runs its maintenance and PowerShell reader setup.

For an incremental snapshot mismatch, the long-lived MCP host opts into
background SQLite WAL checkpoints. The writer uses FULL synchronous commits
and returns only after the graph and its publication metadata are committed.
When the WAL reaches about 4 MiB, the host schedules a passive checkpoint on
the local graph after a short delay. It coalesces requests and stops the
worker on shutdown or after 90 seconds. A reader can keep its old snapshot
through the checkpoint. The next reader sees the committed version immediately.
SQLite retains automatic checkpoints at 65,536 pages and on last close.
If maintenance is busy or interrupted, committed frames remain in the WAL.
Never discard the WAL separately from its database. Profile the foreground
commit and subsequent checkpoint separately when comparing response times.
When a test plan needs a missing or stale compiled projection, Node loads
the required generated indexes into an in-memory SQLite database, repeats
the source hash checks and closes the database after the query. The shared
source graph remains untouched.
MCP already has its own SQLite reader. After a successful build, a save
can overtake publication. MCP checks the published fingerprint against SQLite
and retries once if the new worktree settles. A further change invalidates
the result. A changed snapshot after a slow navigation or failed build can
still use a matching graph published by another process. This last read
has a three-second budget and cannot start a writer.

Input discovery and source reads use at most eight concurrent file operations.
Local incremental Windows builds with at least 8192 paths can split metadata
checks across up to eight short-lived Node threads. Each thread returns sizes
and modification times in Git order. Reads of dirty files still verify their
contents. Smaller inventories, forced builds, CI, smoke runs and read-only
snapshots retain the bounded asynchronous reader. The graph writer holds its
lock until dispatched reads and threads finish, even when an input fails.

While these threads run, the writer reads the SQLite search catalog once for
this attempt. The `sourceInventory` profile includes `catalogPrefetch`.
Inside the write transaction, a local catalog refresh or a change in SQLite
`data_version` on the same connection forces a fresh catalog read. A retry
discards both the file metadata and the catalog from the previous attempt.

Markdown pages and agent guides use the same bounded reader while Roslyn
processes C# changes. Each build hashes their contents even when file size and
modification time match. On large local Windows checkouts with four or more
available processors, a batch over 500 C# or TypeScript files runs both parsers
alongside documentation reads. With eight available processors and at least
2048 TypeScript inputs, two compiler processes split the paths in order
and share the same 128 MiB output limit. The writer drains all parsers, then checks
the worktree again before staging SQLite rows. An intervening edit can trigger
the existing bounded retry without writing a stale projection first. The
final snapshot check still runs before commit. CI, smoke runs and read-only
snapshots retain their bounded scheduling.
Semantic extraction can process independent projects concurrently within the
same worker limit. Each compilation sees only its own targets and the shared
context. Group offsets preserve compilation identities and output order.

The source inventory includes Dockerfiles in supported host and service roots
and Python scripts in selected operational directories. These contribute
stage names and top-level declarations. The extractor skips generic token
harvesting for both formats to keep literal values out of search.

Search projection refresh reserves the dense row IDs of surviving documents.
When the canonical sequence matches the physical layout except for at most
one fingerprint, the writer can keep every slot without building a placement map.
New documents and survivors displaced by a shorter range take free slots.
The readers break ties by path before row ID, so the writer assigns each
path's slots in canonical input order. Multiple documents for one path can
still move together. Physical IDs are local to the projection. Compare
records across builds by path, type and key.

The writer reads and hashes generated JSON files once per build attempt
after the first snapshot, alongside either the tracked path listing or the
file metadata checks. For UTF-8 without carriage returns the writer hashes
the bytes and decodes them only if a projection needs the text. All other
inputs retain the same UTF-8 decoding and CRLF normalization for hashing.
Query, compiled and standalone projections share the captured contents,
including missing files. A retry captures new
inputs. Stable catalog keys already contain the payload digest. The first
occurrence uses that digest directly and duplicates retain distinct hashes.
When the catalog is unchanged, the writer loads keyed payloads only for
search rows it needs to render, including repairs.

When a catalogue changes, the writer compares query and compiled records
by their full keys and retains matching payloads and ordinals. It removes
obsolete keys before reusing a search key at a new position. Contract edges
are compared with multiplicity, including unresolved declarations.

The search fingerprint covers canonical inputs. The version 2 cache stores
fingerprints in physical order with a separate checksum for that layout.
For FTS document sizes and a true integer rowid key, the writer checks
density with a count and both key endpoints. Legacy feature tables still
require distinct IDs and an explicit range and type check.
Content, identity, features and the cache commit in the same transaction.
Updating the layout in place lets SQLite keep unchanged pages out of its
write-ahead log. Owner lookup uses a prefix tree to match project roots.
The project inventory contributes to the public fingerprint. Each record
depends on its own resolved project and layer, so moving one project keeps
unrelated search records reusable. Removing an owner restores path-based
classification. The final ownership validation still checks the whole graph.
An absent, invalid or stale cache, changed parser/schema/writer/ownership implementation,
or incomplete mirrors forces complete replacement. Existing caches upgrade on
their first refresh. Build diagnostics report the refresh mode and written/deleted
record counts. The regression compares full and incremental rows and FTS scores,
including interrupted writes and retry.

Russian context expansion uses the surrounding subjects for ambiguous terms.
For example, a snapshot in a diary entry can refer to food recognition, while
a snapshot of the index does not. The command replay terms require a command,
a key or idempotency, and a retry or replay signal. The ranking fixture checks
both readers on these questions and on unrelated uses of the same words.

CLI context ranking and MCP use the same `SqliteContextSearchReader.cs`, linked into the existing CLI reader project. Node remains the sole writer and the comparison reader for frozen evaluation/parity. Explicit guidance intent recalls long guides by named subjects in their body through a bounded pool. A query requesting both client and server parts reports `multi-layer-request` with low confidence.

Russian recovery and parsing inflections expand through shared policy prefixes.
Parsing acquires decoding/payload terms only when JWT is also present;
ordinary parsing keeps its own context. Conversational regressions verify unseen
inflections against both readers, alongside the unchanged frozen retrieval corpora
and quality thresholds. Policy governance counts contextual expansions in the
same normalization and combined-rule budgets as the full retrieval gate.
The focused context-retrieval group includes these governance checks; changes to
their tools select both retrieval groups.

Adjacent subject words also receive bounded conjunctive identity recall. That pool keeps one representative per path before applying its limit, so duplicate projections cannot crowd out another file. Newly recalled paths are appended without changing existing candidate order or scores.

Trace layer, module, and path filters apply to exact results before an early
return, as well as to ranked candidates. A single exact C# type can also
suggest tests that call its methods through an imported namespace or use its
implemented interface. These hints obey the trace scope and result limit.
Fast test plans check for an already published graph under the build lock
and include the explicit CI workflow guardrail alongside graph-discovered tests.

For directory requests, fast test plans inspect at most 500 graph consumers and
prefer tests with the closest shared source-path ancestors before truncating the
response. File-level owning-test priority and the distinction between required
direct tests and recommended downstream tests remain unchanged.

The experimental graph stores reconstructable code intelligence in
`.artifacts/llm-wiki/code-graph/code-graph.sqlite`. It is a local cache and is
never committed. Human-reviewed policy, acceptance, evidence, journeys, and
architecture documentation remain JSON or Markdown sources in Git.

Source symbols and tokens are read through their existing `file_id` indexes
only when a code record is rendered. Partial refreshes therefore avoid loading
source features for unchanged files; full refreshes retain the same symbol and
token ordering, including duplicate symbol names and empty files. Each refresh
uses one Git path inventory for project roots and documentation paths. The
writer takes untracked paths from its initial NUL-delimited Git status with
`--untracked-files=all`, then appends the tracked paths from `git ls-files --cached`.
This keeps the two blocks in Git order and avoids a second directory walk.
The writer still checks each source's metadata. A retry takes a new snapshot
and rebuilds both blocks. Standalone ownership audits and build plans request
both blocks from Git because they have no initial status snapshot.

Each build also publishes
`.artifacts/llm-wiki/code-graph/code-graph.fingerprint`. Query caches hash this
small sidecar instead of the live SQLite file, avoiding WAL writer/read-lock
races and a full database scan during cache-key construction.

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

Roslyn runtime preparation hashes its project, sources and shared build inputs,
then checks the managed DLLs declared by its dependency manifest. A missing or
changed dependency forces a fresh Release build, including in a read-only
snapshot. A cache marker alone or a newer executable timestamp is insufficient.

For repeated local C# edits, run
`node .llm-wiki/tools/code-graph-dotnet-runtime.mjs --prepare-roslyn` once
from the checkout root. This publishes a framework-dependent ReadyToRun copy
for the current platform under `.artifacts/llm-wiki/roslyn-ready/`. Its SDK
packs may require a one-time restore. Runtime-specific lock files and build
intermediates stay inside the temporary publish directory. All graph writers
in that checkout use the copy while its inputs and outputs match. When it is
absent, damaged or stale, ordinary graph updates use the portable Release build
without publishing. Repeat the preparation command after extractor changes.

On Windows the local writer can reuse the prepared Roslyn process across
incremental semantic updates to the default database. A short-lived .NET
launcher starts the worker with private streams so it cannot keep a closing
MCP session open. Each request opens its own current-user named pipe connection.
The pipe name depends on the checkout, validated runtime manifest and a random
instance identifier. The graph writer lock serializes requests. Only runtime
metadata references survive between compilations. Every request reads the
current source files and context, builds new syntax trees and resolves project
boundaries again, even for edits that preserve size and modification time.

The worker exits after five idle minutes. Set `LLM_WIKI_ROSLYN_IDLE_MS=0` to
bypass it, or set 1000–300000 milliseconds before startup to tune its lifetime.
An existing process keeps its original timeout. Loss of the client during
analysis ends the worker. An unavailable worker or an invalid response falls
back to the ordinary extractor unless the writer has been cancelled.
CI, smoke groups, read-only snapshots, custom databases, unprepared runtimes
and syntax-only rebuilds use separate processes. When graph profiling is
enabled, `roslynMode` records `once`, `started`, `warm` or `fallback` for builds
that actually run C# extraction. With more than 500 changed C# targets the
syntax-only pass parses just those targets. At or below 500, semantic
extraction still uses the referenced declarations as additional context.

The public `context` facade delegates graph preparation to the resolver rather
than eagerly forcing a full graph build. A backend request can therefore create
a C#-only projection on a clean checkout without frontend dependencies; an
`Any` or `Frontend` request subsequently completes the TypeScript projection.

Context and diff queries retrieve a safe frontend candidate superset in their
existing compiled-context round trip, then keep the established PowerShell
scoring and output shape. Changed frontend paths use exact symbol-path selection.
Task-brief intent discovery retrieves C# and frontend candidates together, keeps
the established PowerShell scoring, and reuses the selected context for its
nested exact-path diff. This removes both the direct frontend JSON parse and a
second SQLite/Node round trip. Per-query diagnostics expose selection reuse,
source bytes, source hashes, candidate counts, SQL time, and full round-trip time.

The `query_documents` projection also stores record kind and source ordinal.
Backend-contract discovery uses specialized SQL views for contracts, consumers,
production/test consumers, ambiguity, and unconsumed contracts. The latter
builds one distinct consumed-name set instead of repeating a correlated scan.
Frontend-contract discovery uses the same projection for components, consumer
edges, API calls, translations, and components without direct specs. Both query
tools preserve exact group shape and source order, verify source hashes, and fail
closed instead of silently parsing JSON. Their JSON sources remain committed for
generation and Git review. Projection freshness normalizes CRLF/LF
before hashing so isolated snapshots and cross-platform checkouts keep identical
lineage without weakening content validation. Runtime-owner discovery uses a
specialized query over the same projection: SQL selects the bounded component candidate set, ranks the
owners, and follows only the selected render chains instead of materializing the
1.19 MiB source in PowerShell. Its behavior smoke covers explicit paths,
query-only and Unicode requests, unknown owners, source lineage and bounded payloads.

Task-brief impact analysis uses one fail-closed `task-brief-impact` query over
quality, runtime, sensitive-data, frontend-contract, domain-data,
backend-contract, and architecture-health documents. The query verifies the
normalized hash of every generated source, applies exact changed-path predicates
in SQLite, and transports only matching payloads plus repository-wide
architecture violations. Diagnostics distinguish bytes read to verify freshness
from bytes materialized across the Node/PowerShell boundary. SQLite is the sole
query route; a failed refresh reports an explicit recovery error.
Record keys include source ordinals so repeated fields or consumer edges cannot
be collapsed by the projection's uniqueness constraint.

Standalone migration status distinguishes a SQLite task-brief route from a
SQLite standalone route. Quality, domain-data, runtime, and architecture-health
queries are SQLite-backed through a fingerprinted tooling-only
`Microsoft.Data.Sqlite` assembly. Graph build publishes it under `.artifacts`,
and the loader caches the loaded assembly across tool-script scopes. Runtime
accepts a measured cold-process reader-load cost so production keeps one query
mechanism. Every runtime and architecture-health view has direct behavior
regressions; telemetry reports fresh-process and warm p50/p95 separately. No route
silently falls back.

Standalone privacy discovery uses a specialized query over the same sensitive
documents. Category selection and token/scope matching run before payload
transport, while the existing PowerShell ordering remains the output contract.
The projection also stores the generated summary. Its direct behavior
smoke covers all privacy views, aliases, paths, empty guidance, source lineage,
payload reduction, and separate filtered/unfiltered latency measurements. A
failed projection refresh reports an explicit recovery error.

Impact simulation requests a minimal `{name, root}` frontend feature catalog in
the compiled-context call that its change packet already needs. Ordinary diff
queries do not request or transport this catalog. Alignment therefore avoids a
separate process and the frontend-index JSON parse while retaining exact output;
its dedicated behavior smoke measures both complete simulation latency and the
incremental reuse cost.

General frontend trace also joins the compiled frontend symbol/route records with
frontend-contract documents in one SQLite process. It preserves the established
consumer and AI-dependency traversal over current source files while avoiding two
large PowerShell JSON parses and repeated interpreted scans. The default route
reports both source hashes, scanned/candidate/returned counts, SQL duration, and
full round-trip duration; its behavior smoke checks exact symbol identities,
unknown symbols, query identity, source lineage and bounded output.

The context facade keeps focused tests available when production candidates fill
its bounded search window. If the main search finds code but no tests, it runs
one test-oriented SQLite query with the same query, module, and path scopes.
Only the `tests` section uses these results; production candidates and their
confidence remain unchanged. An unavailable test index fails closed.

Context-search confidence is calculated from the full deduplicated candidate
pool before the requested visible limit is applied, so asking for one or ten
records cannot change the top result's confidence. Margin thresholds and the
record/change-type compatibility rules live in the shared ranking policy and are
consumed identically by Node and .NET. A close next candidate is ambiguous; a
documentation record returned for an implementation change is also deliberately
low-confidence with `record-type-change-type-mismatch`. When several planned
scopes are supplied and the result limit is large enough to represent them,
both readers reserve a visible candidate for each scope without changing the
confidence calculated from the full ranking. A matching basename is
reported separately as `sameNameCandidateCount`; it is a collision diagnostic,
not a claim that implementations are semantically equivalent. The SQL evaluator
reports precision and coverage for every confidence level plus accepted-result
precision, abstention rate, and captured-error rate. The 100-case live gate
therefore protects calibration as well as ranking accuracy.

The committed retrieval suite has a 60-case regression corpus in
its current owner-path layout. When projects move or service facades are replaced
by commands and queries, update the expected source to the implementation that
owns the same behavior. The fixture preflight rejects missing source files before
ranking evaluation. Queries that name a retired API or exclude its replacement
must describe the current behavioral owner too; this migration updates the weight
entry consumer, cycle profile identity, admin locale validation, AI profile
projection, and admin user/billing/audit read cases. These
migrated cases are regression coverage, not untouched blind evidence. Historical
score baselines remain historical; migration does not lower current thresholds
or change the recorded scores.
Node and in-process .NET ranking both recognize sibling module
`Application.Abstractions`, scalar `Domain.Contracts`, and `PersistenceModel`
roots as abstraction, domain, and persistence layers, retaining test and
lookalike-path exclusions. Both readers also reward a completely named compound
file identity using one existing file-name match weight and normalized query
vocabulary in identifier order. Partial prefixes and single generic words do not
receive that reward. Shared contracts, persistence adapters, and the MailRelay
adapter retain their corresponding layer selectors after extraction. Application
query handlers participate in reader/service role matching; command handlers
participate in service role matching. These roles do not replace literal file
identities or grant implementation affinity to contracts, validators, or tests.
For backend read requests both readers can award the same file-name weight
once for a complete compound subject in a `Get…QueryHandler`. Every qualifier
must match. A `ById` lookup requires an explicit detail or ID term.
Tests, guidance, documentation, frontend intent and role exclusions disable
this read-specific match.
When a conversational query matches a ranking policy and names a role explicitly,
both readers also apply the role weight if the query directly names every
non-stop word in the file stem, in any order. This requires at least three
words. A more specific handler needs its qualifiers to earn the same weight.
Both readers use `form` as a role term when ranking frontend form queries.
Generated User and Admin SDK files do not receive the frontend application-service
role boost. They remain searchable by their exact file paths and identities.
Lexical rank counts distinct physical paths, so extra index records for one file
cannot penalize all following files. Contiguous multiword module names retain
module ownership even when mentioned after a generic subject in the query.
This compound-name rule applies to logical `Modules/` owners, not executable
host names mentioned as callers. Prefix-expanded identity queries omit redundant
longer prefixes so inflections cannot multiply one subject's weight during
bounded candidate recall. Backend code and query-document projections receive
the same frontend-intent penalty.

Short query terms of one or two characters use exact FTS tokens in both lexical
and path/title recall. Longer terms retain prefix matching, so `EF` cannot
recall `EffectiveFrom`. Node and .NET share this token-matching contract.

Prefix expansion alternatives ending in `$` match a complete literal term;
other alternatives retain prefix matching. This shares identical English/Russian
expansion lists without widening the English match or raising the 700-rule
budget. Administrative validator affinity requires validation intent, rather
than merely the words admin/email/template. An HTTP interceptor question implies
frontend transport intent even when it omits the word frontend.

Facade-to-handler fixture migrations were checked against their pre-removal Git
sources: `WeeklyCheckInUserProfileService` (`a05f743^`) delegated the profile read
now owned by `GetWeeklyCheckInQueryHandler`; `BillingWebhookInboxService`
(`df0bbf49^`) owned both batch and individual queued-event processing.
`ShoppingListReadService` and `NotificationPreferencesService` (`8bc6f947^`)
owned multiple reads or read/update operations, so their broad cases accept the
corresponding current handlers. `AdminUserReadService` (`c26e4995^`) and
`AdminBillingReadService` (`f5951c4^`) likewise split into query handlers.
`AdminAuditReadService` (`f5951c4^`) specifically owned role-change audit and
impersonation-session reads; its migrated question and targets retain those
operations. `ContentReportAdministrationService` (`be74465^`) owned both review
and dismissal status transitions, now represented by their command handlers.
`AchievementDefinitionAdministrationService` (`be74465^`) owned listing,
creation, and updating definitions; the broad administration case retains all
three current handlers as valid owners.
The broad daily-advice repository case likewise accepts both the read repository
and the write repository introduced for administration imports. The original
query does not specify a read or write operation. Separate strict cases require
the locale-reading repository and the import-writing repository respectively.
This is an adjudicated regression fixture, not new blind evidence; ranking rules
and the top-1, top-10, and MRR thresholds remain unchanged.
Frontend refresh coordination is restricted to frontend or unspecified change
types. Local-day loader affinity requires three temporal terms, distinguishing
timezone calculations from a request to assemble a snapshot for a local day.
Background processing verbs exclude the generic semantic-service boost, and
card intent selects TypeScript component sources alongside dialog and directive
intent.
For an explicit Angular component class, both readers match the declaration
in a ranked TypeScript source and favor its same-stem HTML candidate. A
template request favors the HTML file. Test and style requests keep their
own ranking. If a named DrawerComponent is absent from the pool, a matching
DialogComponent is a related candidate. Verify the template URL and any
rename in source.
For mixed client and handler requests, the shared policy favors a matching
application API service outside the generated SDK. A module query handler
matching several request terms can appear beside it. Confirm the endpoint
in source before treating these two search results as a call chain.
Administrative mutation affinity applies to production administration services
and command handlers only when at least two query identities match, with template
plural normalization.
Its administrative/mutation trigger uses direct query words and excludes read,
audit, and history requests, so expanded update synonyms do not change intent.
Both runtimes use normalized recall terms to recognize requests for contracts,
interfaces, and abstractions, including their plural forms, when waiving the
implementation-oriented abstraction penalty.
Email-template application ownership outweighs the generic administration role;
cleanup affinity accepts translated/synonymous intent but excludes restoration
and explicit job/host requests. Outbox delivery is a processing intent.
The retired locale parser (`be74465^`) wrapped `LanguageCode.TryParse`, now
exercised by template validation. The AI context service (`78e4b522^`) projected
language, token limits, and consent; its migrated question names those actual
fields rather than the former fixture's unsupported subscription-tier claim.

`Test-LlmWikiSqlContextEvaluation.ps1` evaluates all committed corpora through
a bounded two-process pool after one graph refresh. Independent corpora retain
their original batch transactions, per-case result order and quality gates;
the four current Node/.NET parity checks run after the quality assertions through
the same bounded pool, using the .NET assembly built once by the caller. Its
default is one .NET worker: the measured Windows CPU-bound comparison showed
no gain from two. `-RuntimeMaxConcurrency 2` enables an explicit comparative run;
the outer smoke concurrency limit still caps both pools. Corpus
identity, case coverage and order are checked for both readers; failure, timeout
or cancellation stops each remaining worker and its native child processes.
Use `-MaxConcurrency 1` for a serial run. Per-corpus JSON and stderr diagnostics
are written to `.artifacts/llm-wiki/context-evaluation/` with unique run prefixes.

The .NET evaluator also batches its corpus in one read-only transaction on a
private, non-pooled connection. Metadata, document count and the expected
worktree fingerprint belong to that snapshot; they are never cached across
corpora. Its on-demand 64 MiB page-cache target avoids repeated FTS cache churn
and is released with the connection. Candidate ranking and case order are
unchanged. Tests cover exact individual/batch parity, stale, missing and empty
projections, concurrent writer consistency, next-batch freshness and cancellation
cleanup. Repeated requests within the same transaction reuse successful rows
only when the exact query, limit and change type match. Each interactive
search or flow batch opens a new read transaction. Short searches can reuse
one of the last 32 successful rankings after checking the current worktree,
policy, projection metadata and TypeScript readiness. This saves repeated
anchor searches when tracing the same flow with tests. The cache holds no
connections or transactions.

The MCP walks typed edges with one parameterized statement per transaction.
For reverse lookups SQLite starts from the current file's declarations,
tokens or dispatches and probes the existing edge index by kind and target.
The traversal still limits the number of files and links and reports truncation.

.NET lexical and weighted identity recall use compact paths before hydrating
FTS documents. The original record pool and extra distinct-path pool retain
their limits and ordering; final hydration uses rowid lookups with the bounded
pool outermost. Compact-table absence or a missing/null compact row uses the
same FTS path evidence, never a JSON provider. Regression cases cover duplicates,
limits, absent matches and exact pool equality across both SQLite layouts.

The primary corpus lives in
`.llm-wiki/evals/context-search.json` and a separately authored 40-case
challenge corpus in `.llm-wiki/evals/context-search-holdout.json`. The challenge
set includes Russian queries and deliberately indirect implementation searches.
Its recorded pre-tuning baseline was 11/40 top-1, 19/40 top-10, and 0.3276 MRR.
An additional frozen 70-case generalization corpus in
`.llm-wiki/evals/context-search-generalization.json` covers unseen files,
conversational Russian and English, neighboring implementation roles, frontend
utilities, service boundaries, and Wiki operations. Its pre-tuning baseline was
29/70 top-1, 54/70 top-10, and 0.5498 MRR. It is a regression gate, while the
original primary and challenge corpora remain the SQL promotion gate.
The 50-case validation corpus in
`.llm-wiki/evals/context-search-validation.json` was frozen after the structural
ranking changes. Its first-run result was 26/50 top-1, 42/50 top-10, and 0.6224
MRR; after its failure classes were addressed it reached 50/50 top-1 and became
a strict regression gate. The first 30-case probe in
`.llm-wiki/evals/context-search-probe.json` was then frozen and initially scored
13/30 top-1, 24/30 top-10, and 0.5547 MRR. After its failure classes were
addressed it reached 30/30 and joined the regression gate. The independent
follow-up in `.llm-wiki/evals/context-search-probe-2.json` was frozen next and
run once without tuning. Its diagnostic baseline was 17/30 top-1, 26/30 top-10,
and 0.6909 MRR. Generic role and scope improvements raised it to 30/30 top-1,
after which it joined the regression gate. A fresh independent probe in
`.llm-wiki/evals/context-search-probe-3.json` was then frozen with 30 previously
unused targets. Its untuned baseline was 19/30 top-1, 30/30 top-10, and 0.7612
MRR. File-scoped role and intent improvements raised it to 30/30 top-1, after
which it joined the regression gate. The next independent diagnostic set in
`.llm-wiki/evals/context-search-probe-4.json` was frozen with 30 more unused
targets before its only untuned run. Its baseline is 16/30 top-1, 29/30 top-10,
and 0.6708 MRR. File-scoped service, frontend-role, and Wiki-tool intent rules
raised it to 30/30 top-1 without changing its cases or regressing the previous
310 cases, after which it joined the regression gate.
A fifth independent probe in `.llm-wiki/evals/context-search-probe-5.json` was
frozen with 40 unused targets before its first run. Its blind baseline was
22/40 top-1, 36/40 top-10, and 0.6906 MRR. Shared structural-role scoring and
general query normalization raised it to 40/40 top-1. Fourteen probe-4
file-specific identity rules were removed during that work; the replacement
policy uses candidate role, source scope, query/candidate terms, and filename
affinity in both Node and .NET.
A sixth independent probe in `.llm-wiki/evals/context-search-probe-6.json` was
frozen with 30 more previously unused backend, frontend, and Wiki targets. It
deliberately mixes Russian and English behavior-level queries. Its blind
baseline was 9/30 top-1, 18/30 top-10, and 0.4028 MRR. Shared bilingual query
normalization plus structural policy, parser, observer, interceptor, utility,
mapper, workflow, and tool roles raised it to 30/30 top-1 without changing its
cases. It is now part of the strict regression gate.
A seventh 40-case probe adds five equal methodology cohorts: conversational
Russian, mixed RU/EN, adjacent-role disambiguation, behavior-to-test lookup,
and Wiki-intent lookup. Its raw blind baseline was 17/40 top-1, 32/40 top-10,
and 0.5574 MRR. One query that did not name a module was adjudicated to accept
the explicitly reviewed UTC-normalizer implementations; the corrected baseline
is 18/40 top-1, 33/40
top-10, and 0.5812 MRR. General negated-role handling, explicit test-behavior
affinity, bilingual term normalization, and structural source roles raised it
to 40/40 top-1, with every cohort at 8/8. The same work made configured term
lookup safe for JavaScript prototype keys such as `constructor`.
Run either corpus without changing the committed JSON evaluation sources, or
run the combined gate:

```powershell
./.llm-wiki/wiki.ps1 context-explain -Query 'validator admin email template' -ChangeType Backend
./.llm-wiki/wiki.ps1 context-latency -CorpusPath .llm-wiki/evals/context-search-holdout-100.json -Limit 3
./.llm-wiki/wiki.ps1 context-concurrency -CorpusPath .llm-wiki/evals/context-search-holdout-100.json -Limit 10
./.llm-wiki/wiki.ps1 context-policy -FailOnInvalid
./.llm-wiki/wiki.ps1 context-drift
./.llm-wiki/wiki.ps1 context-unseen-draft
./.llm-wiki/wiki.ps1 context-unseen-freeze
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-holdout.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-generalization.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-validation.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe-2.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe-3.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe-4.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe-5.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe-6.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-probe-7.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-holdout-100.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-unseen-20260826.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-postfix-control-30.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 `
  -CorpusPath .llm-wiki/evals/context-search-posttune-control-30.json
./.llm-wiki/tools/Measure-LlmWikiSqlContextEvaluation.ps1 -FailOnRegression
./.llm-wiki/tools/Test-LlmWikiSqlContextEvaluation.ps1
```

The mail regression corpus protects explicit DKIM signing intent against growth
in outgoing journal code, with a separate options-query control. Failed corpus
evaluations retain per-case rankings in `.artifacts/llm-wiki/context-evaluation/`;
the CI Wiki job uploads those JSON reports and tool logs on failure. Original
generalization thresholds remain unchanged.

Each evaluation reports top-1 accuracy, top-10 recall, mean reciprocal rank,
SQL timing, per-query misses, and metrics grouped by the optional case `cohort`.
The regression gate budgets query normalization and candidate ranking
separately (400 entries each) and caps their combined size at 700. This keeps
bilingual vocabulary growth visible without conflating it with path, identity,
and structural ranking complexity. Exact terms and prefixes that share the same
expansion are represented as `|`-separated groups, so one semantic rule is
counted and reviewed once.
Cases without a cohort remain compatible and are reported as `unclassified`.
Each corpus keeps lower regression thresholds
separate from stricter `switchCriteria`. The combined gate requires at least
100 committed cases, both corpora to meet switch criteria, and no top-10 miss.
The current promoted aggregate is 485/490 top-1 and 490/490 top-10: 60/60 on
the regression corpus, 40/40 on the challenge corpus, 68/70 on generalization,
48/50 on validation, 229/230 across the seven probes, and 40/40 on the earlier
holdout. Probe-4, probe-5, probe-6, and probe-7 preserve their blind baselines in
their committed descriptions. The original probe-7 baseline includes the
retired dynamic progress bar. Its mixed-language slot now checks the shared
progress ring's normalization of percentages and accessible values. The
replacement keeps the original cohort size and thresholds. Workstation load
varies, so use elapsed time for diagnosis.

The separate 100-case fallback-retirement holdout is not a tuned promotion
corpus and is not included in the 450-case strict total. Its queries and unique
targets were frozen before the first search run. The blind Node result was
21/100 top-1, 61/100 top-10, and 0.3404 MRR; the in-process .NET reader produced
the same ranks and top-five candidates for all 100 cases. After fixing
limit-dependent candidate pools, positive expansion of negated roles,
Russian/English technical normalization, and structural role affinity, both
readers first reached 57/100 top-1, 100/100 top-10, and 0.719 MRR with zero
exact-rank or top-five differences. A later role-generalization pass raised the
same frozen diagnostic corpus to 96/100 top-1, 100/100 top-10, and 0.9783 MRR
while preserving the promoted and control gates. The original blind result
remains immutable; later results are regression evidence, not new blind
baselines. An earlier fresh-graph regression recorded 99/100 top-1, 100/100
top-10, and 0.995 MRR; this historical measurement does not establish the result
for a subsequently changed checkout. Rerun the live holdout after source moves
and retain any new misses separately from known baseline failures. The live
gate builds the current .NET reader and requires
exact rank and ordered top-five path/score parity with Node. Use a new unseen
holdout for any later generalization claim.

The frozen `context-search-unseen-20260826.json` corpus is a target-aware
synthetic diagnostic: its targets were new, but its query text was generated
from target semantics. It is useful for repeatable regression checks and exact
Node/.NET parity, not as proof of real-user query quality. For a genuinely
independently authored corpus, collect every query manually before search, leave
target-derived placeholders unresolved until then, and use
`context-unseen-freeze`; the freeze tool preserves supplied text verbatim and
rejects missing queries. Its current diagnostic result is 71/100 top-1,
95/100 top-10, and 0.8017 MRR; the live gate requires at least 68/100, 94/100,
and 0.77 respectively, plus cohort minima.

Relocated sources retain their real owner identity. Structural selector aliases
cover module Providers and Presentation, shared HTTP primitives, shared persistence models,
shared domain primitives and Shared/Tooling test roots
in both Node and the in-process reader. A module-qualified neutral backend query
does not penalize its Application entry-point interface simply for being an
abstraction; explicit implementation/layer requests retain their preferences.
Explicit test queries additionally use bounded direct-filename specificity,
computed from distinct candidate paths with integer frequency buckets. This
reuses existing score caps and leaves candidate recall and requested-limit
independence intact. See `docs/ai/wiki-retrieval-ownership.md` for scope and
measured evidence; historical quality figures below are not current guarantees.

Provider relocation preserves its integration-layer preference without adding
an infrastructure-layer bonus merely because its new parent is Infrastructure.
Shared persistence models retain database and infrastructure selectors,
including the owning scope of configuration files. Aliases exclude tests and
similarly named sibling projects; returned paths remain physical source paths.
When a frozen evaluation target moves, update only its path using verified Git
rename evidence. Preserve queries, target identity, historical metrics and gates.
Module consumer Contracts retain abstraction exclusions and penalties, without
being classified as implementation-layer sources. Hyphenated query identifiers
also contribute their compact spelling (for example, stock-count and StockCount),
using the existing score caps and term limits in both runtimes.
For explicit test requests, direct file-name matching reuses the existing English
morphological variants used by lexical retrieval. Each original query term counts
once, and the existing score caps still apply; production candidates retain their
direct-name matching behavior.

A separate post-fix control froze 30 additional unique targets before its first
run and reused none of the earlier 550 targets. Without further tuning it
produced 17/30 top-1, 29/30 top-10, and 0.7079 MRR. Preserve that first-run
baseline. Shared bilingual subject terms and explicit file roles later raised
it to 27/30 top-1, 30/30 top-10, and 0.95 MRR with exact Node/.NET parity.

A second post-tuning control then froze 30 more targets that appear in none of
the previous 580 cases. Its untouched first run produced 18/30 top-1, 28/30
top-10, and 0.7467 MRR with exact Node/.NET rank and top-five parity. General
quality, invariant, test-role, notification, exercise, and change vocabulary
raised it to 26/30 top-1, 30/30 top-10, and 0.925 MRR. Both control baselines
remain immutable and neither control is part of the strict 450-case promotion
total.

The Development MCP reads the existing projection directly with
`Microsoft.Data.Sqlite`. It opens the database read-only, uses the same ranking
policy as Node, and accepts candidates only when the database contains the
exact current change-set fingerprint. Evaluate that in-process reader with a
built MCP:

```powershell
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-holdout.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-generalization.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-validation.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe-2.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe-3.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe-4.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe-5.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe-6.json
dotnet FoodDiary.Development.Mcp/bin/Debug/net11.0/FoodDiary.Development.Mcp.dll `
  --evaluate-context-search .llm-wiki/evals/context-search-probe-7.json
```

The separate full-bundle evaluation runs real SQL retrieval, compact brief,
and fast test planning on one snapshot. It evaluates whether a structured
development context bundle is ready for an agent; it does not evaluate the
quality or factual correctness of a final model-written answer. It gates SQL routing, top-10 scope
recall, bounded expansion, complete components, focused checks, effective
layers, payload size, and end-to-end p95. It is intentionally a deep smoke
evaluation rather than a pre-commit check:

```powershell
./.llm-wiki/tools/Test-LlmWikiDevelopmentContextEvaluation.ps1
```

The evaluation calculates the live change-set fingerprint, so it fails closed
when the database is stale. The graph manager remains the only SQLite writer.
It records the fingerprint in the projection transaction and rolls back if the
worktree changes during the build. `get_development_context` attempts one graph
refresh for missing or stale state, then returns an explicit partial recovery
result when SQL is still unavailable, invalid, locked, or empty. It does not
invoke JSON trace automatically; `trace_backend_flow` remains an explicit
standalone tool. `get_server_status` exposes both
process-local timings and the last 1000 persistent route decisions. Persistent
events contain no query, intent, path, fingerprint, content, or payload data;
they record only route, normalized fallback category, duration, refresh
outcome, and timestamp. MCP persists the same bounded history as compact
UTF-8 JSON and accepts previously indented files. Status derives SQLite-unavailable count/rate, refresh
attempt/success/failure counts, the current SQLite-primary streak, and the
historical retirement threshold without expanding the stored event schema. See
ADR 0014 for the freshness protocol and completed compatibility-trace retirement.

For initial cross-module discovery, call `get_development_context` with
`navigationOnly: true` and a symbol such as `IRecentItemUsageRecorder`.
Inspect `moduleContracts.links` for the owner, declaration path, consumers
and example tests. Check ambiguity and truncation before choosing a change
scope. Navigation skips the brief and test planner unless a complete Git
range was requested. The default plan for an exact unambiguous filename
or stem keeps alternative search hits outside the planning scope.

`moduleContracts.truncationReasons` distinguishes limits on seeds, bridges
and links from partial consumer, implementation, owner and test samples.
For a broad query, a specific operation with a small consumer set can
outrank a shared access port. Name the port explicitly to inspect it.
Test samples try to cover both the caller and the owner. A `compact`
reason means the detailed view can restore additional links.

An exact module port lookup samples up to eight paths per group for
implementations, external consumers, owner references and direct tests.
Broad queries use smaller samples. With multiple sources and no explicit
path, direct consumers of another module's interface outrank incidental
value types from earlier matches. Access contracts and dispatched commands
or queries with an indexed owner handler participate in this selection.
Exact declarations and named implementations
keep their priority. Compare `ownerReferenceCount` with
`ownerReferencePaths` to see whether callers within the module were omitted.
The reader samples implementations across module boundaries before adding
more paths from the same area. For generated clients, a model namespace
import can identify a client use of an ambiguous DTO. The separate
`generatedClientReferences` hints leave the ambiguity count intact.

The graph also indexes SCSS, locale JSON and TypeScript module files.
An incomplete TypeScript projection can make a frontend search unavailable.
Restore the frontend dependencies and refresh the graph before relying on
those results. The contract reader checks both the worktree fingerprint
and the generated backend contract index hash in a single read transaction.

Build or incrementally refresh the graph:

```powershell
./.llm-wiki/wiki.ps1 graph-build
```

The first build scans tracked and untracked C#, TypeScript, HTML, and project
files. C# declarations, identifier references, inheritance, method calls,
object construction, DI, mediator, HTTP, and migration relations are extracted
from Roslyn syntax trees in one batch. A fully qualified request name in a
`[WriteGuarantee("Namespace.CommandName")]` test attribute emits a `write-guarantee`
edge to the request. For same-named commands, the reader requires a resolved
request path and a declared namespace and ignores name-only evidence. The edge points to the test declaration, with no claim
about execution or results. TypeScript declarations, imports,
inheritance, Angular selectors, routes, lazy imports, constructor/inject DI,
resources, constructions, and HTTP calls are extracted through the TypeScript
Compiler API. The client inventory includes `.mts` files, SCSS selectors
and keys from split English and Russian dictionaries. Styles and locale keys
provide search terms without adding symbol edges. Later builds use file size
and modification time for clean files and hash dirty files even when both
metadata fields match. A no-op refresh
does not start Roslyn. Updates run in one SQLite
transaction and deleted files cascade to their symbols and token edges.
Concurrent refreshes use a PID- and token-owned directory lock. A build never
steals the lock from a live owner merely because it is old; an unreadable or
dead-owner lock must also exceed the stale threshold, and cleanup verifies the
ownership token before removing it.

Because the graph is reconstructable, a build that confirms `SQLITE_CORRUPT`
or `SQLITE_NOTADB` while holding that lock quarantines the database, WAL/SHM,
and dependency fingerprint with a unique `.corrupt-*` suffix, then rebuilds
from current sources. Custom database paths publish isolated fingerprint
sidecars. Busy/locked databases, cancellation, permission failures, and
unclassified SQLite errors are not corruption and never trigger quarantine.
The aggregate MCP route refreshes once for the two confirmed corruption codes;
if rebuilding still fails, it returns `context_search_unavailable` with a
recovery action and records `sqlite-unavailable` telemetry.

Semantic enrichment is automatic for ordinary incremental updates. SQLite
uses the symbol name index to select up to 300 distinct C# declaration files
matching the exact spelling of changed files' identifiers. Types and constructors
take priority across all identifier batches. A method name contributes additional
context when it occurs in at most eight distinct C# files or its declaring
namespace matches a namespace or import in a target. This keeps extension
methods such as `ToQuery` visible while preventing unrelated declarations of
`Handle` from crowding out interfaces. Overloads in one file count once.
Targets are always included. Only target files need a project lookup.
Each project sees its own targets and the shared
context declarations. Roslyn
records fully-qualified declaration IDs, selected overloads, implemented types,
and constructed types. A cold rebuild intentionally stays syntax-first so it
does not turn graph bootstrap into a minute-long compilation; exact commands
remain available immediately, while files touched by normal development gain
semantic edges without an extra flag. Syntax edges remain the fallback when a
bounded compilation contains unresolved external types.

Syntax-tree parsing and runtime metadata loading share up to four workers,
bounded by the enclosing smoke concurrency and available processors. Cold
syntax extraction uses the same limit and skips runtime references. Indexed result
slots preserve source, symbol and edge order; semantic compilation still owns
its original project boundaries and reuses runtime references within that call.
Regression checks compare complete serial and parallel results in both modes.
For local Windows updates eligible for threaded inventory, the writer starts
both parsers together when each has at most 500 targets. Once Markdown is read
and both parser inputs have been sent, it can stage generated catalogues while
the parsers finish. The catalogues
have their own tables. Roslyn still reads the previous source symbols. The
writer waits for all three tasks before replacing source rows or rolling back.
The extraction and catalogue timings overlap and must not be added together.

The renderer in `code-graph-context-projection.mjs` and its path, resource
and ownership dependencies determine when all search documents need rebuilding.
Changing only the ranker in `code-graph.mjs` updates the graph fingerprint
and the edited source document. Other search rows remain reusable. Bump the
parser version for changes to extracted data and the search schema version
for incompatible storage changes.

The graph writer uses an on-demand, connection-local page cache. Incremental
MCP refreshes with idle checkpointing allow up to 192 MiB so large contract
index changes can stay in the cache until commit. Full builds, recovery
and ordinary CLI invocations keep the 64 MiB limit.
With `LLM_WIKI_GRAPH_PROFILE_DIRECTORY` set, compare `transactionCommit`
with `databaseOpen`, `buildSummary`, `publicationMetadata`, `fingerprintPublication`
and `databaseClose` in `phasesMs`. Only the SQLite COMMIT is timed in
`transactionCommit`. The summary includes dependency reads before the
final Git scan and row counts during it. The transaction commits the expected dependency fingerprint
alongside the projection. Publication then writes the sidecar. Reuse requires
both copies to agree. A last close can include a checkpoint.
The optional `writer` section records the cache setting, idle checkpoint
mode and WAL file lengths around a write. Its `sourceRowsChanged` counts
changes to source tables including cascades, excluding search projections
and publication metadata. Existing WAL space may be reused.
Do not interpret the difference in file lengths as transaction size.
It also asks SQLite to map up to 512 MiB of the local database file for
reads during the build, including the ownership scan. The mapping limit
controls virtual address space. SQLite can use its ordinary page reads
when mapping is unavailable.
This does not change stored records, transactions or read-connection settings.
Independent ranking assertions in the graph regression share one read-only
search batch, while a single-command request retains transport and full-response
parity coverage. Every ranking scenario and acceptance assertion remains active.

Roslyn also records declared namespaces, namespace-shaped string literals, and
reflection/convention filters that compare `Type.Namespace`. During an
incremental edit it compares the declared namespace with the `.csproj` and
source folder, exposing `namespace-path-mismatch` evidence without treating
ordinary user-facing strings as code. A trace for a qualified namespace works
even when no type has that exact name and reports how many declarations each
convention filter actually selects; zero matches are labelled `EMPTY`.

Query the graph:

```powershell
./.llm-wiki/wiki.ps1 graph-symbol -Query RecipeNutritionUpdater
./.llm-wiki/wiki.ps1 graph-consumers -Query IRecipeOverviewReadService
./.llm-wiki/wiki.ps1 graph-trace -Query RecipeNutritionUpdater
./.llm-wiki/wiki.ps1 graph-impact -ChangedPath Modules/Recipes/Application
./.llm-wiki/wiki.ps1 contract-consumers -Query IRecipeOverviewReadService -Fast
./.llm-wiki/wiki.ps1 graph-relations `
  -PlannedPath Modules/Recipes/Application `
  -RelationKind mediator-handler,di-service
./.llm-wiki/wiki.ps1 graph-coverage
```

Exact backend traces can opt into the graph through the existing facade:

```powershell
./.llm-wiki/wiki.ps1 trace -Query RecipeNutritionUpdater -Fast
./.llm-wiki/wiki.ps1 research `
  -Intent "Investigate Recipes consumers and composition dependencies" `
  -PlannedPath Modules/Recipes/Application `
  -Fast
./.llm-wiki/wiki.ps1 test-plan `
  -PlannedPath Modules/Recipes/Application/Services/RecipeNutritionUpdater.cs `
  -Fast
```

The fast trace route reads the already-prewarmed graph without performing a
hidden refresh, uses exact symbols or high/medium ranked candidates to establish
scope, and falls back to the established semantic trace when graph evidence is
insufficient. Read-only snapshots copy the SQLite database (and active WAL when
present) as a content-addressed dependency, so graph queries remain isolated
without seeing an empty ignored `.artifacts` tree. Commands that require a fresh
compiled projection rebuild the graph inside that stable snapshot, so an active
writer in the source worktree cannot invalidate a long research query halfway
through its graph refresh.
Facade compiler-dependency detection uses the original checkout only when the
current repository is the active read-only snapshot. This matches the graph's
dependency resolution and retains SQLite queries in that snapshot.
An unrelated cold backend checkout builds its private SQLite projection without
TypeScript dependencies. Frontend discovery with missing TypeScript prerequisites
fails with an explicit dependency error; it does not switch query providers.
Fast research requires an explicit module or planned path and returns bounded
source, dependency, and downstream-consumer evidence. Its boundary report keeps
the logical module, current project, physical source root, and target-project
candidate distinct. Fast contract-consumer discovery uses SQLite only as an
exact-file prefilter and then runs the established source-level method/access
analysis over those files. The prefilter includes C# metadata lookups in string
literals when the entire qualified type name matches a declaration. A matching
short name in another namespace does not qualify. Regression tests compare this
prefilter with the complete scan. Source validation, extraction readiness,
architecture tests and delivery gates still apply.

The graph is the computed authority for exact declarations, consumers, typed
static relations, bounded impact, and the fast test plan. Typed edges cover DI
registrations, mediator handlers/dispatch, HTTP routes and clients, Angular
imports/lazy routes/templates, project references, test ownership,
configuration keys, workflow actions, and migration tables/columns. Every edge
stores source path, line, evidence text, parser version context, and confidence.
Typed Roslyn references are ranked before lexical token matches; token matches
remain a compatibility safety net while semantic project compilation is added
incrementally.

`graph-coverage` is the promotion gate from graph-first to graph-only. It
compares the SQLite declarations with every symbol in the committed C# and
frontend indexes. A missing symbol fails the graph regression rather than being
silently accepted. Policy, scoped instructions, ADRs, journeys, acceptance,
evidence, privacy decisions, and reviews remain Git-backed normative sources;
they are not reconstructable code intelligence and therefore are intentionally
not moved into SQLite.

Use graph-only commands for bounded source questions. Use ordinary `research`
and `test-plan` when historical precedent, runtime wiring, policy, or journey
coverage can change the answer. Publication gates continue to validate the
underlying sources even when SQLite selected their affected scope.

An empty backend semantic trace is a successful empty fragment, not a facade
failure. Extracted-module readiness recognizes explicit `Add<Module>Module()`
calls in executable composition roots in addition to legacy registrations from
the monolithic Application dependency-injection files.

Extraction readiness and its optional compile probe are content-addressed by
the complete graph input fingerprint, module, test scope, and probe mode.
Repeated readiness calls return the cached structured result; any tracked or
untracked code, project, module-dependency, or relevant configuration change
refreshes the graph and selects a different cache key. Synthetic dependency
fixtures always bypass the cache.

Run the regression and benchmark with:

```powershell
./.llm-wiki/tools/Test-LlmWikiCodeGraph.ps1
./.llm-wiki/tools/Measure-LlmWikiCodeGraph.ps1
```

The regression reports separate timings for process/ranking fixtures, build and
projection checks, graph queries, and corruption recovery. It verifies explicit
builds and an incremental no-op, then retains an automatic-refresh symbol query.
Seven later read-only manager queries use `-SkipRefresh` against those unchanged
inputs. All result assertions and isolated corruption/dependency fixtures remain
enabled; ordinary caller refresh behavior is unchanged.

The benchmark uses Recipes as a stable cross-layer scenario. Compare exact
symbol trace and contract consumers directly; module impact is broader than the
specialized extraction-readiness analyzer and should be assessed for relevance
as well as duration.

Benchmark scopes use the current `Modules/Recipes/Application` layout and the
nutrition updater's exact source path for focused test planning. Every scenario
reports its actual source-record count and rejects an empty result. Fast research
resolves module-only requests through the application ownership map and reports
the enclosing project for a current module path; a broad boundary without one
enclosing project remains explicitly unresolved.

Context latency and concurrency measurements compare HEAD and content hashes of
modified, untracked and deleted paths before and after the run. An unchanged Git
status or preserved file size/timestamp cannot establish source stability.

Conversational source discovery uses bounded subject-name weights and explicit
frontend/backend intent, with separate transport and Wiki-tool role selection.
Short technical queries retain their existing role interpretation. The shared
`@inflect` expansion operator keeps established English inflections in one group;
conversational questions also use general morphology, including `-ied` to `-y`.
Conditional vocabulary expansion requires all context terms (for example Wiki
plus background work) before adding navigation terms. It counts toward the
existing 700-rule budget and never follows recursive expansion loops.
An explicit compound or digit-bearing identifier absent from candidate identities
marks results `unmatched-query-identifier` and low confidence. This signals weak
retrieval evidence, not proof that a feature is absent from the repository.


## Standalone SQLite queries

All twelve `catalog`, `symbols`, `frontend`, contract, health, domain,
configuration, quality, runtime, sensitive-data and module-list commands query
the SQLite projection. `standalone_indexes` records normalized source hashes and
small headers; ordered section and record tables preserve empty arrays, source
order and full match counts while transporting only the requested items.
Configuration queries flatten keys and environment variables during generation.
Unicode query terms use parameterized literal predicates, including underscores.

The writer refreshes changed snapshots, removes projections for deleted inputs,
and upgrades the standalone schema under the existing graph build lock and
transaction. Missing inputs and stale schema versions cannot produce a fresh result.
Read-only facade calls prepare the projection in their private snapshot; backend
planning and standalone index commands do not require frontend node_modules.
Broad or frontend code search still requires TypeScript and reports `npm ci` as
the recovery action when it is absent.

The PowerShell graph manager validates and forwards native JSON for read actions,
avoiding a second object tree and serialization. Contract, trace and runtime-owner
queries attempt the actual bounded query first and prepare once only when needed.
Security evidence filters and orders records before applying its SQL limit.
Template changes include downstream consumers of their selected component.

Behavior suites use expected symbols, owners, group shapes, scopes, source hashes,
empty results, missing/stale projections, read-only isolation and output bounds.
There is no parallel JSON query implementation or JSON comparison lane. Node/.NET
ranking consistency and frozen historical evaluation artifacts remain valid
independent checks. Cold/warm SQLite telemetry reports p50/p95 without a retired
provider. Latency measurements must distinguish query time from preparation,
process startup and serialization, and record machine load caveats.

For an incremental refresh the writer checks that both FTS tables cover the
same dense range of unique row IDs. It uses FTS5's compact per-document size
tables when available and reads the virtual tables for older projections with
`columnsize=0`. The feature table must contain each ID
exactly once. The ownership scan reads paths from the search table, using
its FTS5 content table directly when the stored path column matches the
expected layout. It checks the corresponding feature rows and sorts distinct
paths for the ownership fingerprint. Distinct spellings that collate equally
require a stable sort of all rows. This preserves order for ties and reports detailed gaps
or duplicates on inconsistent data. Adding a new
path leaves the existing slots available to their current documents.
Git status probes from the writer and Development MCP disable optional index
writes to avoid contending with a developer staging files.

Catalogue queries retain their source order and public keys. For keys ending
in a generated position, the writer indexes a separate identity derived from
the kind, path, semantic key, payload and occurrence among exact duplicates.
Both FTS titles use a single zero in the position slot to preserve term counts
without matching arbitrary positions. Node and the linked .NET reader resolve
the winning row's current key and title through the indexed catalogue in the
same snapshot. Real API line numbers and declaration IDs remain searchable.
Multiple endpoints on the same method and line retain distinct records.

An unchanged dense search projection can repair missing identity or feature
mirrors without rewriting its healthy FTS body. This route requires exact
source, environment and record-cache fingerprints and computes every feature
with the full writer's derivation. Invalid receipts, orphan rows, missing body
records or changed sources use the ordinary complete recovery. Repairs remain
inside the graph transaction and roll back together on failure.

Implicit navigation refreshes can reuse a complete, current publication.
After a writer finishes, waiting processes check the Git snapshot, publication
receipt, schema, TypeScript completeness and search mirrors in a read-only
SQLite transaction. A mismatch returns to the writer lock for a fresh check.
Explicit builds and repair calls keep their full validation path.

Set `LLM_WIKI_GRAPH_PROFILE_DIRECTORY` to an owned artifact directory to record
per-process JSON timings for source snapshots, inventory, extraction, projections,
transaction commit, ownership validation and build-lock waiting. Profiling keeps
the command JSON unchanged and records successful and failed operations.
`contextDocumentation` overlaps `csharpExtraction`. Use `totalMs` for elapsed
time and `contextSearch` for the subsequent SQLite projection work.
Related regression test plans may pass `-SkipRefresh` after an explicit build;
the default test-plan call continues to verify freshness automatically.
