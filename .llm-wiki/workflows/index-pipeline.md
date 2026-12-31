---
id: workflow-index-pipeline
kind: workflow
status: current
title: Run the staged index pipeline
summary: Build or verify independent knowledge indexes concurrently while preserving their dependency order.
tags:
  - workflow
  - performance
  - ci
  - indexes
sources:
  - .llm-wiki/tools/Get-LlmWikiStaleDisposition.ps1
  - .llm-wiki/tools/LlmWikiGeneratedArtifacts.ps1
  - .llm-wiki/tools/LlmWikiCollections.ps1
  - .llm-wiki/tools/Test-LlmWikiCriticalToolContracts.ps1
  - .llm-wiki/tools/Test-LlmWikiAuditSystem.ps1
  - .llm-wiki/tools/Test-LlmWikiProjectionSnapshot.cs
  - .llm-wiki/tools/wiki-system-audit.test.mjs
  - .llm-wiki/tools/Test-LlmWiki.ps1
  - .llm-wiki/tools/Test-LlmWikiLint.ps1
  - .llm-wiki/tools/Test-LlmWikiPortable.ps1
  - .llm-wiki/tools/Test-LlmWikiTools.ps1
  - .llm-wiki/tools/Test-LlmWikiFullAuditShards.ps1
  - .llm-wiki/tools/Test-LlmWikiLinux.ps1
  - .llm-wiki/tools/Invoke-LlmWikiIndexPipeline.ps1
  - .llm-wiki/tools/Write-LlmWikiIndexVerificationReceipt.ps1
  - .llm-wiki/tools/Test-LlmWikiIndexManifest.ps1
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/tools/Build-LlmWikiSymbolIndex.ps1
  - .llm-wiki/tools/Test-LlmWikiSymbolIndexCache.ps1
  - .llm-wiki/tools/Get-LlmWikiContractConsumers.ps1
  - .llm-wiki/tools/Test-LlmWikiContractConsumers.ps1
  - .llm-wiki/tools/Test-LlmWikiModulePageCache.ps1
  - .llm-wiki/tools/Test-LlmWikiBackendModuleModel.ps1
  - .llm-wiki/tools/Build-LlmWikiArchitectureHealthIndex.ps1
  - .llm-wiki/tools/Test-LlmWikiArchitectureHealthToolExclusion.ps1
  - .llm-wiki/tools/Invoke-LlmWikiReadOnlyTool.ps1
  - .llm-wiki/tools/Clear-LlmWikiReadOnlySnapshotCache.ps1
  - .llm-wiki/tools/code-graph-snapshot.mjs
  - .llm-wiki/tools/code-graph-snapshot.test.mjs
  - .llm-wiki/tools/Test-LlmWikiReadOnlyGuard.ps1
  - .llm-wiki/tools/Test-LlmWikiReadOnlyOverlayPaths.ps1
  - .llm-wiki/tools/Test-LlmWikiConcurrentIndexUpdate.ps1
  - .llm-wiki/tools/Test-LlmWikiIndexCheckpoint.ps1
  - .llm-wiki/tools/Test-LlmWikiIndexPipelineCache.ps1
  - .llm-wiki/tools/Test-LlmWikiIndexFingerprint.ps1
  - .llm-wiki/tools/Test-LlmWikiProcess.ps1
  - scripts/Clean-NestedDotnetArtifacts.ps1
  - scripts/Test-NestedDotnetArtifactsCleanup.ps1
  - FoodDiary.Web.Client/.husky/pre-commit
  - FoodDiary.Web.Client/.husky/pre-push
  - scripts/ci/Invoke-WikiPrePush.ps1
  - scripts/ci/wiki-pre-push.test.mjs
  - .llm-wiki/policies/affected-smoke-catalog.psd1
  - .llm-wiki/tools/Invoke-LlmWikiAffectedSmoke.ps1
  - .llm-wiki/tools/Test-LlmWikiAffectedSmokePlanning.ps1
  - .llm-wiki/tools/Test-LlmWikiCollections.ps1
  - .llm-wiki/tools/Test-LlmWikiModulePersistencePolicy.ps1
  - .llm-wiki/tools/Test-LlmWikiContextOperations.ps1
  - .llm-wiki/tools/Find-LlmWikiContext.ps1
  - .llm-wiki/tools/Get-LlmWikiTestPlan.ps1
  - .llm-wiki/tools/Test-LlmWikiToolStartup.ps1
  - .llm-wiki/tools/LlmWikiModuleTestRoots.ps1
  - .llm-wiki/tools/LlmWikiQueryCache.ps1
  - .llm-wiki/tools/LlmWikiChangeSetSnapshot.ps1
  - .llm-wiki/tools/LlmWikiExtractionPlanning.ps1
  - .llm-wiki/tools/Test-LlmWikiKnowledgeIsolation.ps1
  - .llm-wiki/tools/Test-LlmWikiFormattingReady.ps1
  - .llm-wiki/tools/Build-LlmWikiQualityIndex.ps1
  - .llm-wiki/tools/LlmWikiQualityText.ps1
  - .llm-wiki/tools/Test-LlmWikiQualitySelfCoverage.ps1
  - .llm-wiki/tools/Build-LlmWikiBackendContractIndex.ps1
  - .llm-wiki/tools/Invoke-LlmWikiContractReferenceExtractor.ps1
  - .llm-wiki/tools/Build-LlmWikiFrontendIndex.ps1
  - .llm-wiki/tools/Build-LlmWikiFrontendContractIndex.ps1
  - .llm-wiki/tools/Test-LlmWikiFrontendSourceInventory.ps1
  - .llm-wiki/tools/LlmWikiGitPaths.ps1
  - .llm-wiki/tools/Build-LlmWikiDomainDataIndex.ps1
  - .llm-wiki/tools/Build-LlmWikiRuntimeTopology.ps1
  - .llm-wiki/tools/LlmWikiSourceInventory.ps1
  - .llm-wiki/tools/LlmWikiRuntimeTopologyFingerprint.ps1
  - .llm-wiki/tools/Find-LlmWikiRuntimeTopology.ps1
  - .llm-wiki/tools/Test-LlmWikiSourceInventory.ps1
  - .llm-wiki/tools/Invoke-LlmWikiParallelSmoke.ps1
  - .llm-wiki/tools/LlmWikiSmokeSandbox.ps1
  - .llm-wiki/tools/code-graph-candidates.mjs
  - .llm-wiki/tools/code-graph-candidates.test.mjs
  - .llm-wiki/tools/LlmWikiCorpusEvaluation.ps1
  - .llm-wiki/tools/Test-LlmWikiCorpusEvaluation.ps1
  - .llm-wiki/tools/Test-LlmWikiSqlContextEvaluation.ps1
  - .llm-wiki/tools/Measure-LlmWikiRuntimeContextEvaluation.ps1
  - .llm-wiki/tools/Test-LlmWikiImpactSimulationQueries.ps1
  - .llm-wiki/tools/Get-LlmWikiCompiledIndexMigration.ps1
  - .llm-wiki/tools/Measure-LlmWikiStandaloneIndexRoutes.ps1
  - .llm-wiki/tools/Test-LlmWikiStandaloneIndexRoutes.ps1
  - .llm-wiki/tools/Build-LlmWikiInProcessSqliteReader.ps1
  - .llm-wiki/tools/LlmWikiInProcessSqlite.ps1
  - .llm-wiki/tools/LlmWikiStandaloneIndex.ps1
  - .llm-wiki/tools/Read-LlmWikiCompiledIndex.ps1
  - .llm-wiki/tools/LlmWiki.SqliteReader/StandaloneIndexReader.cs
  - .llm-wiki/tools/code-graph-index-query.mjs
  - .llm-wiki/tools/code-graph-standalone-cache.mjs
  - .llm-wiki/tools/code-graph-database-path.mjs
  - .llm-wiki/tools/read-standalone-index.mjs
  - .llm-wiki/tools/Test-LlmWikiStandaloneIndexRead.ps1
  - .llm-wiki/tools/LlmWiki.SqliteReader/DomainDataReader.cs
  - .llm-wiki/tools/Test-LlmWikiDomainDataQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiChangedTools.ps1
  - .llm-wiki/tools/Test-LlmWikiStrictAffected.ps1
  - .llm-wiki/tools/Invoke-LlmWikiObservedStage.ps1
  - .llm-wiki/tools/Start-LlmWikiVerifyWorker.ps1
  - .llm-wiki/tools/LlmWikiIndexCache.ps1
  - .llm-wiki/tools/LlmWikiIndexTiming.ps1
  - .llm-wiki/tools/Manage-LlmWikiVerificationCache.ps1
  - .llm-wiki/tools/LlmWikiVerificationReceipts.ps1
  - .llm-wiki/tools/Manage-LlmWikiVerificationReceipts.ps1
  - .llm-wiki/tools/Get-LlmWikiVerificationStageFingerprint.ps1
  - .llm-wiki/tools/Test-LlmWikiStageFingerprint.ps1
  - .llm-wiki/tools/Test-LlmWikiFullResume.ps1
  - .llm-wiki/tools/code-graph-batch.mjs
  - .llm-wiki/tools/code-graph-process.mjs
  - .llm-wiki/tools/code-graph-performance.test.mjs
  - .llm-wiki/tools/Invoke-LlmWikiFullVerification.ps1
  - .llm-wiki/tools/LlmWikiSmokeScheduling.ps1
  - .llm-wiki/tools/Test-LlmWikiSmokeScheduling.ps1
  - .llm-wiki/tools/LlmWikiSourceMatching.cs
  - .llm-wiki/tools/LlmWikiNativeCompilation.ps1
  - .llm-wiki/tools/LlmWikiProcess.ps1
  - .llm-wiki/wiki.ps1
  - .github/workflows/ci-tests.yml
  - scripts/ci/Assert-WikiCiResult.ps1
  - scripts/ci/Test-WikiCiResult.ps1
  - scripts/ci/Get-WikiSmokeShard.ps1
  - scripts/ci/Invoke-WikiCiChecks.ps1
  - scripts/ci/Test-WikiSmokeShards.ps1
  - scripts/ci/wiki-smoke-shards.json
---

# Run the Staged Index Pipeline

The quality generator publishes a complete UTF-8 replacement atomically instead
of truncating its current JSON file. Readers mapping the old file can finish
while later readers see the new index. Temporary sharing locks receive a bounded
retry; failed publication retains the existing artifact. Transaction source
fingerprints and final freshness checks still decide whether generated output
is current.

Read-only query snapshots live in each checkout's ignored
`.artifacts/llm-wiki/read-only-snapshots` directory. For `D:\FD`, both checkout
creation and cache cleanup use drive D rather than the Windows system temp
directory. Worktrees have their own cache roots; slot locks, retention and
mutation guards still protect concurrent readers. Previous temp caches are
disposable and are not reused from the new location.

Changes to the MCP scope router, SQLite flow reader, and development-context
corpora select both context retrieval groups in affected verification. This
keeps mixed-intent and required-chain coverage in the local verification route.

Standalone index queries bypass full snapshot preparation when their published
source matches a read-only SQLite transaction. Missing or stale projections use
a separate content-addressed cache of the selected JSON index, preserving the
shared graph and the existing Node writer. Source hashes are checked before and
after reads and cache publication; timestamps cannot establish freshness.
The existing .NET reader is reused when available without building it during a
standalone read. Unicode queries and module lists retain Node semantics.
Query results report published-source consistency, while generation checks and
full verification retain their separate authority.

Refresh of a changed standalone index updates only changed record slots and
section metadata. Header-only changes do not rewrite record payloads. Index
updates preserve order, remove obsolete sections and tail records, and remain
inside the graph writer's transaction.

Module-page generation supports `-ReuseUnchangedCheck` in both check and update
mode. Its schema 2 receipt hashes every output Markdown page, all Git-visible
C# contents, the repository path inventory, consumed manifests and catalog,
generator helpers, and physical directories used for abstraction resolution.
Missing, extra or changed output pages invalidate reuse. A successful forced
generation also refreshes the receipt; failed checks and changing inputs never
publish success. The pipeline forwards this opt-in with `-ReuseUnchangedChecks`.
Use the generator without the flag to force reconstruction of every page.
The generator resolves the checkout root from its own source location, so a Git
hook's inherited relative `GIT_WORK_TREE` cannot redirect its manifest lookup.

The pipeline also reuses an unchanged complete update result. It obtains the
writer lock and recovers orphan transactions before consulting its schema 2
receipt. Exact input, generated-output and runtime fingerprints (PowerShell,
CLR, OS, culture, encoding, Node and repository-selected .NET SDK) must match; a hit starts
no generators and creates no backup/checkpoints. A miss runs the normal
transaction. Sources are rehashed after generation and semantic no-op restoration,
before commit; changed inputs cause rollback and cannot publish a new receipt.
Older receipts are regenerated once. Check mode retains its architecture-drift
guard, and strict affected verification still bypasses reuse. Call the pipeline
without `-ReuseUnchangedChecks` to force all selected generators; the `update`
facade enables this opt-in automatically.

When a stale check is explicitly deferred as possibly concurrent work, that run
publishes neither a reusable pipeline success receipt nor a generation receipt.
A subsequent strict check must evaluate the stale output again.

Index hashing uses `Get-LlmWikiRequiredFileSha256`, which throws for missing
files. Query/verification dependency hashing retains its optional `<missing>`
marker. Loading those helpers in another order cannot replace the required
contract. Bulk Git hashing disables text filters so LF/CRLF byte changes also
invalidate reuse. No timestamp-based or cross-request file-hash memoization is used.

The C# symbol generator accepts the same opt-in. Its receipt includes the
production C# path/content set, generator helpers, runtime/culture/encoding and
the exact verified output bytes. Source additions, deletions and renames,
same-size edits with restored timestamps and output corruption invalidate reuse.
The full path rechecks input stability before publishing a receipt. Direct
`-Check` without the reuse flag continues to extract and compare the full index.

Measure cold generation separately from a repeated cache-hit check; OS caches
and concurrent work can dominate wall-clock comparisons. A smaller generator
time alone does not establish an equivalent improvement in the full pipeline.

Generators refill free worker slots within each dependency stage rather than waiting for a fixed batch. Catalog and symbol generators enumerate Git-visible inputs before accessing the filesystem. Stage barriers, timeouts, transaction rollback, and every required generator remain in force.

A complete `-Check` records the generation receipt. Only a successful `verify-full` records full verification after that generation still matches the source and index fingerprints and the facade's failure-registry, change-policy, and source-impact gates have passed. The inner regression runner does not publish full verification by itself. `verify-full -MaxConcurrency 2` bounds outer generator and regression group workers; nested runners retain their own limits. Affected verification cannot promote its scoped success to the full status. Dirty snapshot guards compare content hashes, and cached clones mutated by a read command are discarded.

The receipt writer and Development MCP use culture-independent path ordering.
Source paths are ordered with `OrdinalIgnoreCase`, and manifest index paths are
ordered with `Ordinal`. Earlier receipts produced with culture-dependent ordering
can report stale until a successful `verify-full` records new fingerprints.

Failed focused workers retain complete stdout and stderr beside the stage
transcript as `<group>.stdout.log` and `<group>.stderr.log`. The console still
prints a bounded tail; collected failure records link all three logs. Native
compiler/process errors remain available even when PowerShell transcription
omits them.

Focused workers use short, separately owned native temporary directories, while
retaining the parent's effective NuGet scratch directory through `NUGET_SCRATCH`.
An explicit inherited override is preserved; otherwise the runner resolves the
directory with `dotnet nuget locals temp --list --force-english-output` before
overriding worker `TEMP`. Shared package and HTTP caches therefore retain common
NuGet filesystem locks. The runner cleans only its own native temporary scopes;
it does not clear shared NuGet caches or change package vulnerability auditing.

Runtime topology and persistence-configuration inventories prune their existing
excluded directories before recursion, preserving visible untracked sources and
the default exclusion of hidden files and directory links. The runtime generator
computes its content fingerprint from the same normalized text it parses, and
domain/data reads each candidate configuration once. Runtime queries independently
enumerate and hash current sources on every call, including equal-size edits with
preserved timestamps. Freshness uses filesystem leaf checks and one request-local
SHA256 instance; it retains CRLF/lone-CR normalization, sorted path material and
full content reads without a persistent timestamp cache. Their complete-command
timer includes source verification;
SQL and reader-load durations remain separate.

Runtime source exclusions apply below the checkout root. A checkout inside a
parent named `.artifacts`, `tests` or `bin` retains the same source set and
fingerprint as an ordinary checkout. The source-inventory regression exercises
those layouts, including the private read-only cache layout, on Windows and Linux.

Module source areas come from the Git-visible file inventory. Empty legacy
directories and ignored build outputs must not change generated pages between
a developer checkout and CI. Module abstraction roots resolve to the sibling
`Application.Abstractions` directories after project extraction.

The concurrent-index regression runs its two real pipeline writers in a private
Git clone. Their lock and matching-result reuse are still tested together, while
temporary JSON line-ending rewrites cannot race with the parallel SQLite readers.
The query-cache group depends on graph inputs because it includes task-brief SQL
parity. No regression groups or assertion thresholds are removed for performance.

Quality generation reuses source text only within one invocation, retaining exact
input fingerprinting and identical output records. The retired PowerShell
context-scoring helper had no consumers; active SQLite ranking remains unchanged.
The retrieval corpus pool reports complete case counts and per-corpus process
durations. Successful focused verification forwards those timing lines into the
CI log, so slow corpora remain visible without retaining full worker output.

Read-only queries whose overlays contain only common Wiki, build and CLI-reader
inputs share one exclusively locked checkout for the same HEAD. Their scope does
not change that checkout's contents. Long Full audits use explicit profile/shard
partitions, so independent shards can hold their own private checkout while short
queries retain common-slot reuse. Product edits keep separate scope slots;
every reuse still verifies current overlay hashes and required tool contents,
and mutation detection discards a poisoned clone. The cold-checkout regression
therefore builds an empty private graph once for backend planning and the twelve
indexes, while the source checkout remains without a database or frontend packages.

Slot lock files remain stable coordination points between invocations. Queries,
automatic pruning and explicit cache cleanup take the same exclusive slot lock
before touching a private clone. Cleanup removes the clone and ready marker,
while retaining the small lock file so waiting processes cannot acquire different
locks for one slot. Busy clones are skipped by both cleanup paths.

Context-search batches use a connection-local 64 MiB SQLite page-cache target to
avoid repeatedly reading the same FTS pages. SQLite allocates pages on demand;
concurrent corpus workers each have their own cache. The batch restores the prior
setting after success or failure and retains one read transaction, complete case
coverage, deterministic ordering, and next-batch visibility of committed writes.

Tool startup checks already loaded helper functions directly, without triggering
PowerShell module discovery. Test planning ignores empty proposed paths instead
of walking the repository root, and an empty verification-receipt directory does
not require hashing source inputs. Existing receipts still receive full current
input validation before they can satisfy a command.

Mutable tool-smoke registries are redirected to `.artifacts/llm-wiki` instead of editing canonical knowledge and relying on `finally` restoration. Index updates persist an in-progress transaction snapshot under the Git directory; the next update restores any interrupted transaction whose owner process no longer exists before making new changes.

The monolithic audit starts its synthetic learning lifecycle with empty promotion,
experiment, eval and health registries. Existing canonical observations must not
change fixture candidate ordering, task counts or approval eligibility.

Smoke logs and source-inventory fixture sandboxes stay under the run's repository artifacts. Independent native Git repositories use `New-LlmWikiSmokeFixtureDirectory -IndependentRepository` in the short, owned run/group temporary directory, selected by `LLM_WIKI_SMOKE_EXTERNAL_SANDBOX`. Their paths do not inherit the checkout's depth; the architecture-cache regression exercises this with a deliberately deep logical checkout and real Git cache checks. Standalone independent fixtures use a PID scope under the system temporary parent. Native temporary files, `TEMP`, `TMP`, and `TMPDIR` share the runner's group scope. Cleanup verifies the owned parent and exact fixture/run name before removing those directories.

Changes to the native fixture helper or architecture-cache regression select the
index-selection checks and invalidate their cached success receipt. The stage
fingerprint regression verifies content changes even with unchanged Git status
and restored modification timestamps.

Independent fixture creation also initializes Git and verifies a local `.git`
before returning the directory. A failed native initialization must stop the test
before Git can discover and modify the parent checkout. Publication receipts,
cache/timing, extraction, dependency, Git-path and task-baseline fixtures use this
mode; source-inventory fixtures retain their separate repository-relative scope.

Test plans expose `required`, `recommended`, `fullRegression`, and `satisfied`
command groups. Direct owners remain required. A broad production consumer set
is represented by one recommended composition build instead of many project
builds, while content-addressed local verification receipts prevent unchanged
successful commands from being presented as pending work.
Changed-symbol discovery batches long `git grep` alternative sets under a bounded
native command length and unions the path results. Large generated or imported
change sets therefore preserve semantic test ranking on Windows without exceeding
the process command-line limit.

Ordinary `wiki verify` is always affected and resumable. `wiki verify-full` keeps the explicit full-repository gate but defaults to independently maintained `Focused` regressions; `-VerificationProfile Core|Full` opts into legacy monolithic audits. CI always runs the complete Focused catalog. Pushes and manual CI additionally run the Full audit as parallel Core, Workspace, and Orchestration matrix jobs, each with its own checkout and SQLite cache. The stable `LLM Wiki verification` gate waits for the focused job and the aggregate result of all three audit shards and rejects failures, cancellations, and unexpected skips; only pull requests expect the Full audit to be skipped. API compatibility, dependency inspection, and review reporting remain required steps in the focused job and expose separate CI timings. Worker failure artifacts have distinct names. Successful stage receipts survive a later timeout, so rerunning `verify` continues from unchanged green stages rather than replaying them. Every verify run owns `.artifacts/llm-wiki/verify-runs/<run-id>/progress.json` and its own stage logs; the legacy `verify-progress.json` is only the latest-run pointer. Inspect an exact run with `wiki.ps1 verify-status -VerifyRunId <run-id>`; tests and automation may also reserve a unique ID through the same parameter. The affected-smoke stage reserves a 360-second expected duration and a 600-second hard timeout so the promoted 490-case context-search suite and diagnostic corpora can complete alongside graph prewarm and other selected smoke groups on slower CI runners.

When concurrent unfinished frontend work makes frontend indexes stale, use
`wiki verify -Area Backend` to verify only backend generators and receive an
explicit message that frontend freshness was intentionally not evaluated.
`-Area Frontend` provides the inverse diagnostic. Area verification is a local
diagnostic and never replaces the full uncached CI gate.

`wiki lint` is the fast prerequisite for both verification commands and CI. It
checks page contracts, sources, generated ownership, local links and anchors,
transitive page reachability from the canonical index, and high-confidence
credential signatures before expensive index work begins. Its isolated
regression fixtures run immediately after it in the verification gates.

The unified `wiki.ps1` entrypoint also pins ISO timestamps to JSON strings on
PowerShell versions that otherwise coerce them into `DateTime`. Nested tools
therefore compute the same deterministic hashes on Windows and Linux.
It forwards `-ProposedPath` to the direct `brief` and `test-plan` planning
commands so they can classify intended files before a Git diff exists.
The alias `-PlannedPath` accepts normal PowerShell arrays and a
semicolon-delimited convenience form. Context and privacy commands receive the
same normalized scope.

`wiki update`, `wiki verify`, `wiki verify-full`, and CI then use the same
dependency-aware index pipeline:

1. Source indexes run concurrently: catalog, C# symbols, frontend, frontend contracts, domain/data, configuration, runtime, and sensitive data.
2. Backend contracts and quality wait for the symbol index; module pages wait for the catalog.
3. Architecture health waits for catalog, backend contracts, frontend contracts, and quality.

Frontend symbol and contract generators reuse their Git source inventory for
both extraction and freshness. Tracked files and new non-ignored files are
included; deleted paths and ignored dependency, build and test-report trees
are excluded before filesystem enumeration. Architecture-health uses the same
Git enumeration for route sources and includes route contents in its receipt,
so a route-only edit cannot reuse stale consumer evidence.

The module-page generator takes one in-memory snapshot of the relevant C# source
files, caches area-prefix lookups, and derives host namespace references from
that snapshot. Do not reintroduce recursive source-tree reads inside the
per-module loop; the backend-module regression explicitly guards this contract.
The C# symbol, domain, and module indexes recognize C# 15 union declarations
and closed hierarchies.
Contract-consumer discovery reads each candidate C# file once, skips per-line
PowerShell iteration when its text lacks the contract word, and reuses matching
text for declaration and consumer analysis. This reduces uncached generation
work while preserving the candidate inventory, line and word matching semantics.

The default concurrency is four processes and can be changed for constrained environments:

```powershell
./.llm-wiki/tools/Invoke-LlmWikiIndexPipeline.ps1 -MaxConcurrency 2
./.llm-wiki/tools/Invoke-LlmWikiIndexPipeline.ps1 -Check -MaxConcurrency 4
```

Focused smoke routing is declared in
`.llm-wiki/policies/affected-smoke-catalog.psd1`. The catalog owns path patterns,
priorities, parallel-safety, graph dependencies, and dominance rules. Its
regression verifies that every tracked Wiki tool maps to a smoke group and that
every concrete non-fallback group has an execution handler. Catalog aliases expand
to validated concrete groups before requested-group filtering.

`code-graph` is a compatibility alias for `code-graph-core` and `trace-output`.
The core group retains Roslyn, TypeScript, and graph regressions in the early
parallel batch. Trace output, frontend SQL queries, and quality-risk checks run
once in the serial group after graph writers finish. Full CI selects the same
37 concrete groups. Local graph changes retain all six checks; the former
graph-to-trace suppression must not drop the unique quality-risk regression.

The strict-shapes group also checks both model-routing and verification-plan
item-ID projections under strict mode. Their formerly separate unreferenced
test scripts have been consolidated into `Test-LlmWikiCollections.ps1` without
dropping empty, mixed, legacy, duplicate, or normal-object cases. Deleted item-ID
test paths also select the strict-shapes replacement rather than checking removed
files through the generic tool contract. The change-policy
group includes the 24-case module persistence policy regression with current
real repository paths and the current Services/ mail-service prefix. Linux smoke and development-context evaluation remain
supported diagnostics. `Test-LlmWikiContextOperations.ps1` remains a manual
structured-explanation, ranking-budget, unseen-draft, and tracked-state check.
An absent internal caller alone does not make a diagnostic obsolete.

SQLite context uses one query implementation and exact fingerprinted result
caching. Cold and warm context-cache SLA checks retain their existing limits.

`read-only-guard` remains a compatibility alias for all four original regression
scripts. Its `read-only-isolation` child runs the destructive test fixtures in a
private Git clone and cleans up that clone and its snapshot cache. The already
private `sqlite-cold-checkout` child can overlap with it in the parallel batch.
`read-only-retrieval` retains retrieval and ownership assertions and joins the
stable-graph reader batch after shared code-graph writers. `-MaxConcurrency 1` runs the same child
groups sequentially for diagnosis; no assertions or receipt checks are skipped.

Read-only clones seed their graph through SQLite's online backup API. Copying
the database and WAL separately races with concurrent checkpoints and can lose
committed rows. The backup is published only after completion. Slot identity uses the repository,
partition and product overlay scope; the content receipt still includes `HEAD`
and exact source hashes. A new revision resets the exclusively locked private
checkout and applies the current overlay, retaining ignored compiler and graph
caches instead of creating a full checkout for each commit.
Queued readers recapture the changed paths after acquiring the slot. If a save
overtakes preparation, the guard replays the new overlay once and checks its
contents and Git refs again. A second conflict stops the query before the tool runs.
Git ref hashes also invalidate the content receipt when history changes without
a checkout change; refresh mirrors refs into the detached private clone, including
deleted refs, before Git precedent analysis. Verbose milestones separate
checkout, overlay and SQLite backup time. Mutation rejection, final
source validation and the bounded retention policy still apply.

Groups marked `ParallelSafe` run concurrently in priority order. The long
code-graph lane starts in the first worker batch to reduce idle tail time.
Groups marked `StableGraphParallelSafe` run together only after that batch and
the remaining serial fixtures finish. This batch contains trace, standalone
index and retrieval readers; it does not overlap corruption or recovery writers.
The planner exposes all three batches and the dispatcher preserves each group's
assertions, receipts, cancellation and diagnostics. Fixtures prove both the
writer barrier and concurrent reader dispatch. Context corpus evaluation uses
up to four SQL workers and two runtime workers, bounded by the outer smoke limit.
The monolithic Core/Full audit reports timings for context/diff, planning,
compatibility/index contracts, topology/privacy, and its individual nested
regression suites. These measurements do not change assertions or SLA limits.

The Full audit accepts `-AuditShard Core|Workspace|Orchestration|Governed` through
`Test-LlmWikiTools.ps1 -Profile Full`. Core owns baseline and standalone evidence
checks. Workspace runs governance, migration, export, evidence, and handoff.
Orchestration initializes two conflicting workspaces and decision/blocker journal
entries through the normal tools, validates them, then runs the original scheduler
scenarios independently. Governed remains the complete combined compatibility
option. The frozen inventory in `Test-LlmWikiFullAuditShards.ps1` verifies each
shard's exact assertion count and hash against the complete audit, including
common memory and model-outcome isolation assertions run by every shard.
CI uses separate checkout/cache roots and
`fail-fast: false`; the final gate requires the aggregate matrix result. Local
`-AuditShard All` remains the default complete sequential audit. Run individual
shards sequentially in a shared checkout to avoid contending on the snapshot
lock; independent CI jobs provide their parallel isolation.
Changing audit assertions selects the bounded `facade-contract` group locally,
including the frozen inventory guard. Review assertion coverage before updating
its expected hash; the full monolithic audit remains opt-in.

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

Parallel smoke gives every worker a run-local fixture sandbox and redirects
`TEMP`/`TMP` plus task IDs into that owned run directory. Cleanup validates exact
sandbox paths before removal. A concurrent change elsewhere in the shared
worktree is reported but is not attributed to the smoke run merely because it
appeared between two global status snapshots. On failure the runner writes a
cancellation receipt, allows a grace interval, then terminates remaining process
trees. Code-graph prewarm reports its cache-miss reason, duration estimate,
heartbeat, timeout, and diagnostic log path before worker fan-out.

The forecast uses the rolling median from the last five successful local runs
of each generator and calculates the staged parallel critical path rather than
summing every generator. Timings are machine-local under `.git/llm-wiki`; when
history is missing, static cold estimates are used. Output reports a range, the
sample basis, and the slowest sampled generator.

During iteration, select only indexes affected by the current diff:

```powershell
./.llm-wiki/wiki.ps1 update -AffectedOnly
./.llm-wiki/wiki.ps1 update -AffectedOnly -ContractIndexesOnly
./.llm-wiki/wiki.ps1 repair-verify -Reason '<evidence-based grouped review reason>'
./.llm-wiki/wiki.ps1 verify -AffectedOnly
./.llm-wiki/wiki.ps1 verify-fast
./.llm-wiki/wiki.ps1 verify-strict-affected
```

`verify-fast` is the explicit local completion gate for tiny, visual UI,
maintenance, and bounded bug work. It runs lint, the
dependency-aware affected-index check, change policy, and source-impact review,
while strict full verification remains enforced by CI. When every
stale affected index artifact is already modified in the working tree, the fast
gate reports the checks as deferred because parallel Wiki work is possible and
tells the current session not to overwrite them. This is an iteration-only
diagnostic; source-impact findings caused by those artifacts are reported but
not enforced in that fast run. Full `verify` remains strict and must pass in
the integration session before commit, push, or final handoff. In every other
stale case, the pipeline emits one canonical `wiki.ps1 update` repair command
in addition to the focused `update -AffectedOnly` option.

`repair-verify` is the fixing facade for a stale affected change: it performs
one atomic affected update, discovers source-impact obligations, optionally
records one supplied rationale across all pending page IDs, and then runs the
resumable affected verify. Without `-Reason`, it stops before the expensive
verify and prints the exact grouped review obligation instead of failing late.
Focused groups that compile task briefs or change packets declare their code-graph
dependency in the smoke catalog, so the parallel runner refreshes SQL projections
after generated indexes change and before those groups start.

`verify-fast -VisualUiCompletion` is an iteration gate rather than a publication
gate: it prints the affected index plan without regenerating or requiring current
compiled artifacts. Run `ui-finalize` once after the visual series to update the
accumulated affected indexes and execute the uncached strict affected gate.

`verify -Fast` is a supported compatibility spelling of `verify-fast`. Ordinary
`verify` runs every stage through an observed runner: it prints stage start and
duration, emits a heartbeat every 10 seconds, applies a stage-specific timeout,
and reports the exact standalone diagnostic command when a stage fails or times
out. Its tool-regression stage is affected-aware and executes independent focused
groups concurrently: product-only changes skip Wiki evals, known Wiki tools map
to their owning regression group, and unknown tools receive a bounded parser
contract instead of falling back to the monolithic tools suite. When adaptive
evals are selected, their shards subsume separate routing and experience runs so
the same workflow is not replayed twice. `verify-full`/CI retain every focused
regression group. Cheap contract, policy, and impact stages use shorter limits.

The observed child owns an atomic result receipt and the canonical passed-stage
receipt. If a terminal or API client stops waiting, completed work therefore
remains resumable even when the parent process cannot publish its final status.
Use `wiki.ps1 verify -Detached` for a background run and
`wiki.ps1 verify-status` for its current stage, worker liveness, log, and resume
command. Recovery never kills a still-running worker merely because its owner
shell disappeared.

Contract-consumer smoke and extraction compile-probe smoke are separate groups.
Changing consumer discovery no longer pays for a temporary-project build; edits
to extraction simulation still run that stronger compile proof.

Each index worker also emits its own heartbeat and has an independent timeout.
Timeout handling terminates the complete process tree on Windows and modern
.NET runtimes, preventing abandoned PowerShell descendants. Update mode holds an
exclusive repository-local lock and snapshots the generated tree; an internal
failure or worker timeout restores that snapshot before releasing the lock, so
parallel sessions cannot publish overlapping or partially successful updates.
After every completed dependency stage it also writes an atomic generated-tree
checkpoint and records the stage name. Backup and checkpoint snapshots have
verified file manifests and immutable directories; state references are published
only after the full copy verifies. A failed initial backup leaves the original
generated tree intact. Restore prepares and verifies its replacement before
moving the current tree. If an external client kills the owner
process, the next update restores the latest completed-stage checkpoint rather
than the original snapshot, falling back to the verified original backup when
the checkpoint is corrupt. Unusable recovery snapshots are retained with an
explicit error. Existing per-generator content receipts then reuse
those completed outputs and continue with the first unfinished stage. A normal
tool failure still follows the catch path and rolls the whole transaction back.
Existing transaction state files publish through filesystem replacement; initial
publication uses a move to an absent path. Overwriting through the PowerShell
provider is avoided because its force path deletes the destination first.
Starting a later index worker unsuccessfully also stops earlier workers before
rollback. The adaptive verification wrapper uses the shared bounded process batch
with limited concurrency, captured stdout/stderr, deadlines, and sibling cleanup
on startup failure. Graph extractor subprocesses have their own deadline and
AbortSignal handling; timeout, cancellation and output overflow stop their tree.
After a successful update, the transaction compares generated JSON structurally
and text artifacts with normalized line endings. If a builder changed only
serialization formatting, the original artifact is restored and omitted from the
Git diff; meaningful model changes remain visible.

Local `verify` and `verify-full` enable resumable stages by default. CI remains
uncached; `verify-strict-affected` also deliberately bypasses stage receipts.
Each passed stage receipt is keyed by HEAD plus only the
working-tree inputs relevant to that stage. Adding a source-impact receipt no
longer invalidates already-passed indexes or adaptive evals, while a real input
change still invalidates its dependent stage. The five newest receipts per stage
are retained. Hooks and CI omit this switch and therefore remain fully uncached.
Pure focused groups retain group-specific source patterns. Graph-dependent
groups and the aggregate gate include product-source edits as well as Wiki
inputs and runtime versions. Full-stage resume uses the same fingerprint
implementation, including NUL-delimited Git paths and content hashes for
Unicode names and rename destinations. Review-only metadata stays with the
separate source-impact gate and does not invalidate graph smoke.

`verify-strict-affected` is the final local gate for a grounded visual UI change.
It is read-only and deliberately bypasses verification and index caches, stale
deferral, and unrelated full-repository smoke. It runs portable lint, affected
indexes, affected smoke, change policy, and source impact. CI continues to run
`verify-full`, so scoped strictness never replaces repository-wide integration.

After a successful non-deferred run, `verify-fast` stores a worktree-local
content-addressed receipt under the ignored Git directory. The receipt binds
HEAD, resolved base ref, explicit task scope, completion mode, PowerShell/OS
identity, and hashes of every modified or untracked file. Repeating the command
with the identical state returns immediately. Git raw metadata is included so a
file-mode-only change also invalidates the receipt. An exact match returns
immediately. In visual UI mode, a stylesheet-only delta since the last successful
receipt reuses prior source-index and source-review evidence, then reruns the cheap
policy/impact checks only for that CSS/SCSS delta. Any non-style edit, commit, new
or deleted non-style file, scope change, mode change, or runtime change invalidates
that incremental reuse. Strict `verify`, `verify-full`, and CI
never consume it.

The deep-freshness receipt hashes every query dependency declared in
`.llm-wiki/policies/query-indexes.json`; the Development MCP reads that same
manifest for status. Index updates acquire the exclusive update lock before
recovering interrupted transactions. They persist an atomic `initializing`
marker before copying the rollback tree and bind the owner PID to its process
start time. Recovery prefers the last verified completed-stage checkpoint.
Only stale markerless initialization and incomplete `initializing` transactions
are discarded. Unreadable or corrupt in-progress state is retained for diagnosis;
legacy state uses its complete original backup, never its unverified checkpoint.

The pre-commit hook runs `git diff --cached --check`. The pre-push hook checks
whitespace in outgoing commits with Git, including root and merge commits.
It also runs Wiki page contracts and source-impact review enforcement in an
owned temporary checkout of each outgoing revision, without Node.js or .NET
dependencies. The scope includes every outgoing commit, deleted paths and both
rename endpoints; dirty working files cannot hide a missing committed receipt.
It handles every updated ref, skips deleted refs and excludes history already
known on the remote when a new ref is pushed. The Wiki worker has a 60-second
timeout, preserves logs under `.artifacts/llm-wiki/process-batches/` and removes
only its owned checkout. Wiki index freshness, retrieval regressions,
frontend/backend checks and Storybook builds run in CI.
Stylesheets do not select compiled-index generators. Changes to the hook select
the real deletion/rename/Unicode/new-ref/multiple-ref/merge whitespace regression
and invalidate its cached receipt.

Adaptive routing regression, adaptive experience/lifecycle regression, the
integration-scan contract, and three deterministic eval shards are independent
read-only checks, so strict verification runs them concurrently and still fails
if any process fails. Shards partition cases by stable source order; every case
runs exactly once and each shard reports its own assertion total. Their
individual durations remain visible, and `Test-LlmWikiAdaptiveWorkflow.ps1`
still defaults to `-Group All` for a simple standalone full regression.

The quality, backend-contract, frontend, and frontend-contract generators use
local content-addressed receipts in both update and iterative check modes. A hit requires matching hashes
for every declared source input, upstream compiled index, generator and shared
helper, plus the current generated output. The pipeline prints an explicit
cache-hit message. Any source, generator, dependency-index, or output change
invalidates its receipt and runs the normal freshness computation. Receipts
live under ignored `.artifacts/llm-wiki/index-cache`; they are never committed.
Input fingerprints are calculated by one `git hash-object --stdin-paths`
process with explicit BOM-free UTF-8 and then folded into a SHA-256 manifest,
instead of opening every input separately through PowerShell. The fingerprint
regression covers Unicode paths, stable ordering, duplicate and missing inputs,
and same-length content changes with a restored timestamp.

On a cache miss, the quality generator keeps one normalized Git path snapshot,
uses dictionaries for test references and per-file critical symbols, and avoids
repeated `FileInfo` materialization. The backend-contract generator consumes the
same Git-declared input list instead of recursively traversing the repository;
both retain semantic `-Check` comparison against the committed canonical JSON.
Quality text processing uses an in-process compiled helper for ordinal substring
references, UTF-8 path sort keys and nonblank line counts. It preserves overlapping symbol names,
test-file order, case sensitivity, LF/CRLF handling, and Unicode whitespace;
it does not substitute token matching or measured execution coverage. The helper
source participates in the generator fingerprint and its edge cases run in the
existing self-quality regression.
Architecture health builds lookup tables for project paths, production reference
targets and consumed contract names once per invocation. Case-insensitive
invariant-culture comparisons retain PowerShell membership semantics, while
output ordering still follows the original source arrays and sorted allowances.
These lookups are invocation-local; content hashes are still recomputed and no
timestamp-only cache is used to decide whether sources changed.
Read-only snapshot execution resets the native exit status before each tool:
pure PowerShell commands must work in a reused snapshot even when a fresh process
has no native exit variable, or a prior command left a failure status. Actual
tool failures and source mutation still fail the guard.
Backend contract references are found by a content-addressed .NET helper under
ignored `.artifacts/llm-wiki/contract-reference-extractor`. Its Aho-Corasick
automaton scans each source once, applies the same ASCII identifier boundaries
as the compatibility regex, constructs and formats the complete canonical index
in-process, and reports compact metrics separately from JSON. Build publication
is serialized by an exclusive lock, incomplete runtimes have no ready marker,
and the generator falls back to the exact PowerShell regex when the compiled
helper cannot build or execute. The focused regression compares comments,
strings, overlapping names, Unicode, definition exclusion, and the full current
repository output; `-RequireCompiledScanner` turns fallback into a test failure.
The launcher executes the framework-dependent assembly from the exact `bin`
artifact directory and requires its sibling runtime configuration before writing
the ready marker. A stable lock file serializes publishers on both Windows and
POSIX systems; intermediate `obj` assemblies are never executable candidates.
Compiled Wiki helper projects remain tooling inputs only: catalog, symbol,
backend-contract, quality, and architecture-health regressions reject
`.llm-wiki/tools` entries as production evidence.
CI deliberately bypasses verification-stage resume and retains a complete
deterministic check. `-ContractIndexesOnly` defers quality, module-page, and
architecture-health analytics during feature iteration; the ordinary affected
update/verify refreshes them once at publication finalization.
After a cache miss that proves an output current, check mode refreshes the
receipt as well. Consequently a manual verify pays the cold computation once
and a later affected freshness check can reuse that content-addressed proof;
a source edit still invalidates it.
The affected pipeline also records a tool-set-specific aggregate receipt over
all relevant repository inputs and compiled outputs. This lets an immediately
following affected freshness check with `-ReuseUnchangedChecks` return after one native hash pass instead
of replaying uncached catalog, symbol, domain, sensitive-data, and module-page
generators. Strict affected verification and CI do not request this reuse.

The unstable-input cache regression recognizes native rejection diagnostics
across ANSI styling and wrapped error lines. It still requires a failed execution
and byte-identical saved receipts; an unrelated worker failure cannot satisfy
the expected rejection message. Failures include the child output for diagnosis.

Concurrent index updates serialize on the durable Git-directory lock. A second
session waits instead of failing immediately, then recomputes its input and
output fingerprints while holding the lock. When they match the receipt written
by the first session before lock release, the waiter reuses that result and does
not rerun the generators. If the worktree changed while it waited, it performs
its own atomic update normally. The focused concurrency regression launches two
real domain-index updates and requires the second process to take the reuse path.

The pre-push hook no longer builds .NET projects or performs artifact cleanup.
For explicit isolated builds, use repository-level `--artifacts-path` and clean
only the owned scope through `Clean-NestedDotnetArtifacts.ps1 -RootArtifactPath`.
The cleanup preserves `.artifacts/llm-wiki`, sibling build outputs and other
sessions' task artifacts. This keeps compiled helper runtimes and index caches
available and prevents cleanup from deleting another session's SQLite database.

Nested cleanup prunes the repository root `.artifacts`, `.git`, dependencies
and directory links before descending, and selects each project artifact tree
only once. Scoped targets are validated before any deletion, including trailing
separators and linked ancestors. The CI fixture regression exercises cache and
sibling-scope preservation, descendant cleanup and rejected unsafe targets.

C# test changes select the backend contract and quality indexes and their
dependent architecture health checks. Changes under a `tests/` directory also
refresh module pages. Production C# changes can affect configuration regardless
of the filename. Changes to `FoodDiary.Web.Client/angular.json` select the
catalog and its dependents. Wiki tool and tool-test changes select quality and
architecture health. Stylesheet-only changes select no compiled index.

Use `wiki smoke -SmokeGroup tools -AffectedOnly` during iteration. Its dispatcher
maps adaptive routing, solution/design planning, integration scanning,
dependency analysis, and facade changes to existing focused regression suites
and prints per-group duration. Unknown shared-tool changes run the bounded syntax
and invocation contract; the monolithic `Test-LlmWikiTools.ps1` suite is never an
automatic fallback. The unscoped tools smoke executes the full focused group
catalog with dependency-aware concurrency. `verify-full` uses that catalog by
default; the monolithic `Core` and `Full` audits are explicit profiles. Long
focused groups start first, successful child output stays in per-group logs, and
failures preserve the log tail and artifacts. Explicit `-VerificationProfile
Core|Full` facade options and `-FullTools`/`-CoreTools` script options remain
available for targeted diagnostics and profiling.

Use `-BaseRef <ref>` for a committed range or `-ChangedPath <path[]>` for an
explicit scope. The conservative dependency map still runs derived indexes and
architecture health when their source indexes can change. Final handoff and CI
continue to use the full pipeline.

Plan mode emits `Affected path count` and `Affected index tools` on the ordinary
PowerShell output stream. Tests and shell hooks should consume these stable plan
fields instead of parsing human-oriented `Write-Host` diagnostics.

An Angular `*.spec.ts`-only change selects the frontend source and frontend
contract indexes, quality, and downstream architecture health. Adding or removing
tests changes the spec inventory, direct component spec links, and test-gap
counts even when production code is unchanged. It does not select backend source
or sensitive-data generators.
Stylesheet-only changes select no compiled index because no generator reads CSS
or SCSS contents. Template-only changes select the frontend and frontend-contract
indexes plus downstream architecture health, but skip quality and sensitive-data.
The pipeline prints per-generator and total duration to make remaining hotspots
visible instead of treating index latency as an opaque fixed cost.

Workers are isolated PowerShell processes with real exit-code propagation. A failed worker fails its stage and prevents dependent stages from running. Parallelism changes execution time only; every existing generator and freshness check still runs.
In update mode, backend-contract and quality writers complete before the separate
module-page stage reads their outputs. This prevents Windows memory-map readers
from overlapping file truncation. Read-only check mode retains parallel derived
validation. The concurrent-update regression holds its isolated writer until the
waiter reports real lock contention, so the assertion does not depend on process
startup speed.
After a complete focused group set passes, the runner records one aggregate
content-addressed receipt. An unchanged repeat validates that fingerprint once
and skips child-process fan-out; a relevant product or Wiki edit restores the
ordinary per-group validation path. A group publishes its receipt atomically
only when its starting and completed fingerprints match; the aggregate gate
also rejects input changes during the run.

The `workspace-policy` focused group checks process-local policy reuse against
full validation, including same-size edits with restored timestamps, malformed
or missing files, alternate policy paths, caller mutation, and validator changes.
It runs in the complete focused catalog and for changes to its validator,
regression, or policy source.

SQL search batches read their document count once inside a read transaction.
Concurrent writers can commit while every query in that batch observes one
snapshot; the next batch reads fresh metadata. Compiler subprocess failures
preserve both stdout and stderr, including MSBuild diagnostics written to stdout.

`wiki verify` is the interactive affected gate. `wiki verify-full` and CI add the
portable contract, index freshness, and the complete focused regression catalog.
The legacy monolithic `Core` and `Full` profiles are audit-only because they
repeat hundreds of facade calls and do not scale for daily verification. Use
`./.llm-wiki/tools/Invoke-LlmWikiFullVerification.ps1 -FullTools` or `-CoreTools`
only when profiling that legacy coverage explicitly; neither mode is selected
automatically. A direct `Test-LlmWikiTools.ps1` invocation defaults to the
parallel focused catalog; `-MaxConcurrency` controls its worker count. Pass
`-Profile Core` or `-Profile Full` explicitly to run legacy monolithic coverage;
those profiles print phase timings, and `Full` includes the exhaustive
orchestration audit.
`Full` also prints ten sequential governed block durations for workspace
invariants, repair learning, verification planning, context strategy, learning
outcomes, migration/audit, evidence reuse, conflict preparation, extended
orchestration, and final handoff. Their sum is the governed phase; the extended
orchestration summary repeats one block and is not an additional phase.
Full verification completes the index freshness checks before starting the stateful
tools. This prevents tool-smoke readers from observing generated files while
index workers are replacing them. Index workers remain concurrent within their
dependency-aware stage, and every non-zero exit is propagated. CI runs the common
checks and four complete focused smoke partitions in independent checkouts.
Each smoke checkout owns its graph and retains the serial mutation rules;
two child workers per shard bound contention. The checked partition must contain
every `IncludeInAll` group exactly once. Common checks never publish a
full-verification receipt. The stable Wiki aggregate requires common validation,
all focused shards and every Full audit applicable to the event.
These jobs run alongside backend and frontend checks.

Use the focused commands before the full gate:

```powershell
./.llm-wiki/wiki.ps1 smoke -SmokeGroup portable
./.llm-wiki/wiki.ps1 smoke -SmokeGroup linux
./.llm-wiki/wiki.ps1 smoke -SmokeGroup tools
```

The Linux group uses the pinned
`mcr.microsoft.com/powershell:7.5-ubuntu-24.04` Docker image on non-Linux
workstations and directly executes the portable group on Linux.

After these gates, CI publishes the compiled LLM Wiki change-review report to
the GitHub job summary so reviewers see the same scope, risk, and readiness
assessment.

Affected smoke uses the cold-checkout time budget after expanding the legacy
read-only group into its constituent groups. Each executed parallel smoke run
persists `.artifacts/llm-wiki/parallel-smoke/<run-id>.timings.json`, including
graph prewarm, total wall time, and group durations sorted by cost. Parallel
group times overlap and must not be summed as elapsed time. Timing summaries
survive successful sandbox cleanup; aggregate cache hits retain the prior
receipt duration and do not execute a new run.

Independent lanes use the median of up to five recent successful executions at
the same worker count to start longer groups first. Cached, failed and incomplete
runs do not supply new duration samples. A lane with incomplete history retains
the catalog order; `-Scheduling Catalog` selects that order explicitly. Serial
checks and the stable-graph boundary keep their existing isolation rules.
`verify-full -ResumePassedStages:$false` forces both full stages and nested smoke
groups to execute, while retaining graph and compiler caches.

Module generation shares captured C# text with its contract-consumer scans only
within the request. Compiled substring and path-prefix matching retain the same
ordinal/case rules, source ordering and live inherited test evidence. Cache
fingerprints include the native implementation and its loader dependencies.
The 26 cache and hook-environment scenarios use a two-module fixture with multiple
outputs and Users contract evidence; full index verification checks all modules.

To profile the complete focused catalog even when a regression fails, run
`./.llm-wiki/tools/Invoke-LlmWikiParallelSmoke.ps1 -AllGroups -CollectFailures`.
This diagnostic mode continues through the remaining parallel and serial groups,
records failed exit codes and log paths in the timing summary, and still fails
the overall run without publishing an aggregate success receipt. Normal
verification retains fail-fast behavior. Existing successful group caches remain
available; use `-NoCache` only when fresh execution of every group is necessary.

Lexical search hydrates its bounded candidate pool using FTS rowid lookups.
An explicit SQLite `CROSS JOIN` keeps that pool outside the FTS content reader;
otherwise the planner can scan and hydrate the complete document table before
joining the limited results. The candidate regression checks the actual query
plan as well as records, ranking ties, path diversity and missing-feature rows.

## Verification source stability

Fast verification records only the fingerprint captured before its checks.
Full verification and observed Wiki stages reject source drift before publishing
reusable success receipts. Switch arguments are normalized identically in the
parent and worker. Verify progress includes process start identity; a stale PID
alone never proves that a previous worker is active or that verification passed.
On Linux, new progress records bind the kernel boot ID and `/proc` process start
ticks. This avoids cross-process drift in .NET's reconstructed wall-clock start
time. Other platforms retain the exact UTC start identity. A recorded token
mismatch never falls back to a matching legacy timestamp; old records without
tokens retain exact legacy matching.
