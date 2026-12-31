---
id: workflow.query-context
kind: workflow
status: current
sources:
  - .llm-wiki/tools/Get-LlmWikiContextExplanation.ps1
  - .llm-wiki/tools/Write-LlmWikiContextQueryObservation.ps1
  - .llm-wiki/policies/change-policies.json
  - .llm-wiki/tools/Find-LlmWikiContext.ps1
  - .llm-wiki/tools/Invoke-LlmWikiReadOnlyTool.ps1
  - .llm-wiki/tools/LlmWikiQueryCache.ps1
  - .llm-wiki/tools/Get-LlmWikiDiffContext.ps1
  - .llm-wiki/tools/Get-LlmWikiTaskBrief.ps1
  - .llm-wiki/tools/code-graph.mjs
  - .llm-wiki/tools/code-graph-identity.mjs
  - .llm-wiki/tools/code-graph-query-terms.mjs
  - .llm-wiki/tools/Ensure-LlmWikiSqliteProjection.ps1
  - .llm-wiki/tools/Test-LlmWikiCompiledIndexQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiDiffContextQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiTaskBriefQueries.ps1
  - .llm-wiki/tools/Build-LlmWikiCatalog.ps1
  - .llm-wiki/evals/context-search-holdout-100.json
  - .llm-wiki/evals/context-search-holdout.json
  - .llm-wiki/evals/context-search-probe-4.json
  - .llm-wiki/evals/context-search-probe-3.json
  - .llm-wiki/evals/context-search-conversational.json
  - .llm-wiki/evals/context-search-security-regression.json
  - docs/adr/0058-browser-sessions-in-the-existing-api.md
  - .llm-wiki/policies/context-search-ranking.json
  - .llm-wiki/tools/Test-LlmWikiContextRanking.ps1
  - .llm-wiki/evals/context-search-unseen-20260826.json
  - .llm-wiki/generated/repository-catalog.json
  - FoodDiary.Development.Mcp/Wiki/WikiQueryService.cs
  - FoodDiary.Development.Mcp/Wiki/SqliteWriteGuaranteeReader.cs
  - FoodDiary.Development.Mcp/Wiki/SqliteContextSearchReader.cs
  - FoodDiary.Development.Mcp/Wiki/SqliteFlowScopeReader.cs
  - .llm-wiki/evals/development-context-flow-coverage.json
  - .llm-wiki/tools/LlmWiki.SqliteReader/ContextSearchReader.cs
  - AGENTS.md
  - scripts/ai/wiki-feedback.mjs
  - FoodDiary.Development.Mcp/Diagnostics/WikiSessionUsage.cs
---

# Query Repository Context

Before a private checkout is refreshed or used, the guard verifies that Git
resolves the expected working tree and its own `.git` directory. If Git for
Windows discovers a parent repository in a deeply nested checkout, use a
shorter project path and retry. The guard refuses to refresh the parent.

An explicit `-BackendOnlyRefresh` read-only route retains that mode during nested
generic context lookup, including backend design/topology preparation. Explicit
frontend lookup still requires TypeScript. The scoped mode is restored after the
snapshot call and participates in context-cache identity; it does not change the
caller checkout or silently authorize a partial frontend projection.

A provider notification or callback also searches for the webhook when the
query mentions a payment or an HTTP endpoint. For a duplicate payment, check
both the handler's event ID lookup and the processor's transaction. Notification
feed queries alone do not imply a webhook.

For an existing provider operation include the known provider and operation name
or pass its confirmed module/path scope. A query such as `billing portal session
management provider flow` is ambiguous across configured billing providers; a
top candidate is a navigation lead, not the active production provider. Use
`trace` for the endpoint/handler/provider chain and confirm configuration in its
owning source. Do not add a provider-specific ranking rule merely to force an
underspecified query to select one implementation.

For short lists of C# identifiers, give the exact type names first. Matching
source files rank in the requested order. A list of module names can also
surface each module's own query handler. To locate an implementation, name
the interface and at least two of its members. A candidate must declare all
those members in the same module as the matching interface to get this boost.
Verify the implementation relationship in code. Explicit scopes, role
exclusions and requests for tests keep their usual ranking.

When looking for a backend read handler, name the full subject and any
qualifier such as `archived`. Include `detail` or `id` for a single record.
The ranking explanation shows `complete query subject` when the handler
matches the compound subject and lookup type.

Ranking-policy changes also require the focused .NET
`SqliteWikiContextSearchTests` through change policy. Retrieval corpora and
Node/.NET parity alone do not cover reader rejection and negative cases.

Each CLI context request probes the live graph status before cache reuse. Its
bounded `currentWorkspace` token carries the repository identity, Git HEAD,
content fingerprint, changed-path count and freshness state. The cache key reuses
this token within that request instead of invoking Git and hashing the same
workspace again. Dependency hashes are still checked separately; the next
request performs a new status probe, including same-size edits with preserved
timestamps. A global token cannot replace a scoped cache snapshot. Module source
directory discovery runs only on a cache miss.

CLI and MCP context ranking share `FoodDiary.Development.Mcp/Wiki/SqliteContextSearchReader.cs`. The CLI adapter restores indexed layer, module, role, and test features while preserving its response shape. Identical concurrent MCP command-cache misses share a bounded gate; cancelling a waiter leaves the running command intact.

For an architecture review, list two to twenty distinct PascalCase C# names
separated by spaces or commas. The `.cs` suffix is optional. Each name gets
an exact filename lookup, including when a planned C# file anchors the review.
If each maps to a single source file, close scores between
the named production files can support medium confidence. An unexpected
alternative, missing name or duplicate still calls for a closer look.
Compact MCP navigation favors a specific cross-module operation over shared
IDs with more consumer areas than the sample can show. Check
`compactOmittedLinks` and use `includeDetailedContext` to inspect those links.
Path limits in `truncationReasons` apply to the visible links. For tests,
name one operation and its caller, for example `IRecentItemUsageRecorder
CreateMealCommandHandler tests`. That operation keeps the larger test
sample, even when multiple sources match. A named integration suite stays
visible ahead of incidental tests. A service or feature name also helps
select a suite with indexed references. For example, look up
`MealRepository MealItemProjectionReadModel day summary tests` to inspect
the owning model, its consumer and the related integration suite.
For a broad list, navigation can show twenty source paths and use twelve
sources for contract discovery. Follow `additionalContractSymbols` with a
focused query to inspect contracts beyond the six sampled links.

One- and two-character query terms use exact FTS tokens in both lexical and
path/title recall. Longer terms retain prefix matching. This keeps framework
acronyms such as `EF` from recalling unrelated identifiers such as `EffectiveFrom`;
the Node graph search and the .NET reader apply the same rule.

The MCP development bundle keeps implementation and test discovery together for
mixed requests. Explicit flow requests expand from source-name anchors into
bounded SQLite type and mediator relationships. `flowScope` reports relationship
evidence, missing stages, and truncation; it does not certify a complete runtime
chain. Ordinary navigation keeps ten paths; flow requests including tests or
background jobs allow twelve. When navigation starts from a planned file,
`expandedScopePaths` also retains explicitly named files from the first ten
lexical candidates after the flow paths, up to twenty paths overall. A file
name, repository path or compound stem such as `code-graph-inputs` can match.
These extra paths leave the graph links and planning scope unchanged.
Compact output keeps forty links and preserves
the missing-stage warnings. The flow-coverage corpus checks every required form,
handler, service, and worker from the observed assessment failures, including
English paraphrases. It measures source coverage separately from packet assembly.
The Infrastructure context layer includes host-registered cross-module SQL
read projections in `FoodDiary.ReadModel.Composition`.

For a specific write use `trace_backend_flow`. Its `data.writeGuarantees`
reports the declared commit owner, replay conditions and source links to tests.
It distinguishes explicit regression links from files referencing a name.
A stale graph, an ambiguous declaration or missing markers leave uncertainty
explicit. Check the handler, transport and provider before assuming a retry is safe.
When modules share a command name, resolve the declaration path first.
A matching namespace distinguishes qualified integration evidence. The reader
discards name-only matches for such requests. A handler-only trace with an
ambiguous target still needs source inspection.

The CLI reads candidate features in one parameterized batch from `context_search_features`, joining the FTS table by rowid. It selects the first source row for each requested path and record type, preserving the earlier feature selection and candidate order without scanning the FTS table once per candidate.

For explicit instruction questions, a bounded subject-specific pool recalls long agent guides whose bodies contain the named subject. Queries requesting both frontend and backend remain low-confidence and ambiguous. Frozen corpus targets and thresholds are unchanged.

For compound subjects, adjacent query words are matched together in the path/title index. A bounded pool reserves distinct paths before limiting rows; only missing paths are appended, preserving existing lexical order and scores. This prevents repeated projection records from excluding another relevant file.

For unscoped C# navigation the Node and .NET readers also consider singular
forms and interface names such as `ISyncStore` for adjacent query terms.
In a ten-result page, up to four lower positions can show strong filename
matches displaced by role or module scoring. Look for `direct subject coverage`
in the ranking reasons. Explicit module and path filters still take priority.

For a named module, a question about its API and calculation can surface the
module's controller, HTTP mappings and calculator together. For example, try
`TDEE API daily calorie calculation` or `TDEE расчёт суточной нормы калорий API`.
The extra role terms apply only to this selection step. For a test query such
as `тесты репозитория уведомлений`, the readers also match translated subject
words across unit and integration suites, including tests in a shared project.
Both selections use the same four positions and preserve the leading six.

## Retrieval regression checks

Application files are retrieval inputs: adding a renderer or moving a module can
change rankings even when Wiki scripts are untouched. CI runs
`Test-LlmWikiSqlContextEvaluation.ps1` through the focused Wiki regressions,
using frozen corpora, quality thresholds and Node/.NET parity checks. Run it
locally when changing retrieval behavior. Index freshness alone does not validate
search quality. Pre-push checks outgoing whitespace, affected page contracts, and
source-impact reviews against the committed revision.

On failure, inspect `.artifacts/llm-wiki/context-evaluation/`. Reports contain
per-case expected/actual paths, confidence, score margins and ranking reasons;
the console also lists missed cases. Check role specificity and exact file
identity before adding a path-specific rule. Keep frozen thresholds and expected
answers intact. A generic renderer name is insufficient evidence of localized
resource ownership, and a query naming a projection must not receive a generic
reader-service bonus. Both search runtimes must apply the same rules.

For a known class and method, query `TypeName.MethodName` or `TypeName MethodName`.
Files named after the type rank ahead of topical matches. Check the reason
`file and declared member` against the source. The weaker `file in member lookup`
only identifies the file. Neither reason proves that a particular overload runs.

The MCP reader keeps at most 32 recent small rankings in memory. Identical
requests under the same policy can reuse the parsed terms. Each lookup
checks the current policy, projection metadata, required language coverage
and worktree fingerprint before returning a ranking. The service reads
contract links in a pinned transaction while hashing the source index.
A stale hash discards those links. The final worktree check still applies.
The scoped planner cache includes policy and graph inputs. A response that
reports a satisfied check goes back through the planner for receipt validation.

For a scoped test plan, the resolved paths determine whether Angular consumer
lookup is needed. A mixed change keeps that lookup. During a single JSON plan
request, receipt validation can also provide the fresh file hashes for the
query cache. Generated indexes and review metadata affect the query cache
while remaining outside the verification receipt fingerprint.

For a Russian symptom query, start with the observable action and its subject.
For example, try `Что мешает отправить чужую фотографию на распознавание еды?`
and check the image access contract in the recognition handler. A mention of
both the dashboard and cycle calendar adds statistics candidates only when the
question also refers to nutrition or calories.

The lexical candidate budget is filled to distinct source paths while retaining
all rows and ordering from the original lexical window. Additional paths contribute
their best FTS match, with source-row order breaking ties. Duplicate code, contract
and quality projection records cannot crowd another file out of the pool, and
existing representations remain available for ranking. Node and the read-only
.NET reader use the same selection; pool limits and ranking scores are unchanged.

Keep the working tree stable during evaluation. A runtime `snapshot-mismatch`
means source/index state changed, not that every query ranked incorrectly.
The parity gate reports unavailable runtime context separately; finish edits
and index generation before rerunning the complete evaluation.

Search supplements the existing lexical and identity candidate pools with at
most `identityCandidatePoolLimit` candidates from a compact path/title FTS index.
This index excludes document bodies so long pages retain title-based recall.
The Node writer rebuilds it with the search projection after a schema change;
the .NET reader remains read-only. Both runtimes recognize English `-es` plurals
such as `indexes` while retaining previous query alternatives. Pool limits and frozen evaluation thresholds remain unchanged.

Use the context resolver before exploring a cross-cutting change. It returns a
compact packet built around one unified ranked candidate list, plus derived
Wiki pages, scoped instructions, controllers, implementation files, symbols,
tests, and recommended verification commands. Some legacy-shaped sections such
as projects, routes, or dependency-injection registrations can be empty on the
SQL route; use the ranked paths and their reasons as the primary navigation
contract.

If the ranked window contains no tests, the resolver makes one additional
test-oriented SQLite query with the same module, query text, and path scopes.
Its results populate only `tests`; production ranking and confidence are
preserved. This prevents a large API surface from hiding focused module tests.

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

On a clean checkout, backend-oriented context requests can bootstrap the SQLite
projection without installing frontend packages. That backend-only refresh
publishes C# and generated query documents and marks the TypeScript projection
as incomplete. A later `Any` or `Frontend` context request automatically performs
the full graph refresh. If the TypeScript compiler is unavailable, the full
refresh fails immediately with an actionable `npm ci` message; it never waits for
a late parser failure and never silently switches to JSON.

JSON result callers reuse an exact content-addressed result keyed by the query
arguments, HEAD, relevant worktree paths, and the selected source dependencies.
SQLite routes use the graph dependency fingerprint and exact source dependencies.
`-Module` derives application paths through the backend module map, including
`Modules/<Module>/Application` and supported legacy layouts. Context also keys on
the complete graph change-set fingerprint, so an
unrelated edit that changes that projection can invalidate its result cache.
Unchanged orchestration calls avoid querying and transporting catalog/symbol
records again.
Text output remains an uncached interactive view.

Required smoke tests check diff, task-brief and context behavior directly. They check
normalized source hashes, changed-path candidate reduction, multi-scope
coverage, and bounded SQL/transport overhead. Context coverage includes
frontend results and test recommendations across frontend-specific queries.
Task-brief tests preserve explicit planned paths, prove that SQLite intent selection is
reused by nested diff, and checks the seven-source impact projection across
compact and full results. It guards duplicate preservation, normalized source
hashes, freshness bytes, materialized payload reduction, and end-to-end latency.
Backend- and frontend-contract query tools apply the same freshness/no-fallback
contract in specialized SQL views with direct behavior groups. Generated JSON
remains only a build input and a Git-review artifact for compiled indexes.

## Review confirmed lookup gaps

Codex follows the feedback rule in `AGENTS.md` after confirming a missed file
in source. Run `node scripts/ai/wiki-feedback.mjs report 30` to see recurring
gaps over the last 30 UTC days, grouped by tool, reason and expected file.
Start with repeated misses and check the suggested files against current code
before adding a regression case.

Linked worktrees share local records under `<git-common-dir>/llm-wiki/codex-misses`.
Records contain the day, tool, reason, hashes of tracked paths and an optional
hash of the Codex thread identifier. The report
resolves those hashes against the current checkout. With `CODEX_THREAD_ID`
available, retries for the same gap in one thread count once per UTC day.
No conversation or search text is collected.

After using a discovery, follow the `used` rule in `AGENTS.md`. Select one
representative file per outcome per task. For example, record `consumer`
when following a contract link revealed a worker that needed its own change.
Skip sources you already knew and suggestions you did not use. Keep reporting
confirmed misses even after a useful follow-up.

The separate `codex-uses` directory stores only the UTC day, tool, outcome
and optional thread pseudonym. The tracked file contributes to an opaque key
that deduplicates retries per thread, day, tool, outcome and file. The
`usefulness` section counts confirmed uses by tool and outcome. Its
`mcpSessions` counts identified threads with observed MCP calls. Both CLI
and MCP feedback in the reporting window can match a thread. A thread with
both uses and misses contributes to both counts and to `both`. Threads with
neither are `unlabelled`. Uses without a matching thread remain in
`unlinkedUses`. These observations do not measure task success or time saved.

The `usage` section combines daily counters from
`<git-common-dir>/llm-wiki/codex-usage` for up to 30 UTC days. Each MCP
process publishes its own snapshot asynchronously. Calls to the four
discovery tools contribute duration, errors, cache attempts and signals such
as low confidence or truncation. A request can involve several cache lookups.
Signals can overlap and need source confirmation before they count as misses.
For failed calls, inspect `errorCodes` across sessions or per tool.
Older snapshots report `unclassifiedErrors`. For partial responses,
`componentFailures` counts each failing component once per call, including
`graph-refresh`. Unrecognized categories become `other`. No free text is stored.
Use `flowTruncated` for graph limits and `contractsTruncated` for contract
limits. `compactContractsFiltered` counts requests that intentionally retain
only direct links for an exact declaration. Older snapshots contribute to
`unclassifiedTruncated`. Each truncated call counts once in the combined total.

Compare `routing.withRefresh` and `routing.withoutRefresh` to find slow searches.
Both report the latency of the whole search route, including any wait for a
writer. Samples without a duration or refresh flag stay in the overall count.
Cache counters describe MCP memory lookups. A miss can still reuse the full
test plan on disk in the PowerShell bridge.

Use `usage.currentSession` to find the calling thread when its pseudonym is
available. Request metadata takes priority over the server environment.
Groups marked `process` count activity without a known thread. Older feedback
and gaps without a matching session remain in `unlinkedConfirmed`. A zero
call count can mean that the server predates collection. Check `dropped`
and `unreadableLogs` before interpreting the totals.

The separate `routing` section summarizes retained MCP samples across worktrees.
It can include evaluations and omits expired samples. A successful route can
still miss the right file. These counts cannot establish a search success rate.

## Examples

```powershell
./.llm-wiki/tools/Find-LlmWikiContext.ps1 -Module Billing -ChangeType Api

./.llm-wiki/tools/Find-LlmWikiContext.ps1 `
  -Module Fasting `
  -Query notifications `
  -ChangeType Backend

./.llm-wiki/tools/Find-LlmWikiContext.ps1 `
  -Query "AI dashboard" `
  -ChangeType Frontend `
  -PlannedPath @(
    'FoodDiary.Web.Client/src/app/features/dashboard'
    'FoodDiary.Web.Client/src/app/components/shared/ai-input-bar'
  ) `
  -Format Json
```

`-Module` is matched against the executable application-module graph, remains
the returned module identity, and includes its generated module page and a
representative application implementation when available. `-Query` adds
free-text search terms. `-ChangeType` adjusts ranking and emits area-specific
checks. `-PlannedPath`/`-ScopePath` boosts candidates in the declared
directories and feature roots; when the visible limit can hold them, the
resolver preserves at least one ranked representative for every supplied
scope. Explicit paths take priority over the module's inferred implementation
root. For example, asking for Recipes Application and Presentation with a
limit of two keeps one match from each layer, even though Application is
also the inferred root. A frontend-only query suppresses unrelated .NET clusters.
CamelCase-aware token boundaries ensure a short term such as `AI` matches
`AiPhotoResult`, but not the letters inside `MailInbox`. `-Limit` controls the
maximum visible results per category; the resolver searches a larger bounded
pool so focused tests and scope representatives are not lost behind production
matches.

For frontend work, `implementationFiles` searches tracked TypeScript, template,
and stylesheet sources. Planned paths guarantee representative coverage rather
than acting as an exclusion boundary, so a strongly relevant dependency outside
the supplied scopes can still appear. Results expose rank, score, confidence,
and explainable reasons such as `planned scope affinity`. This list is intended
to answer “where is the implementation?” more directly than the broader symbol
sections.

For multiword component names such as `AI input bar`, the search can
surface the Angular template even in a mixed Russian and English query.
Name a stylesheet, class or test explicitly to focus on that source.
For a component and its styles, try `DayNutritionSummaryComponent styles`.
List two to twenty bare frontend filenames to request them in order. A
unique match can pin a template, stylesheet or TypeScript source. Ambiguous
names and test files still follow ordinary ranking. To find the templates
that use a component, ask for `HydrationHistoryComponent consumers` or
`fd-ai-photo-result consumers`. The search checks indexed consumer records
against the complete component name or selector.
Feature activation questions can surface the matching backend options
class when the complete feature name is present.

Frontend test planning requests contract consumers in the same SQLite
snapshot as the change summary. Plans without frontend paths skip this
extra projection. An explicitly supplied contract set still takes precedence.

## Interpretation

Scores rank navigation candidates; they do not establish authority or prove
that a file must change. Read the returned wiki pages and applicable
`AGENTS.md`, then verify the result against code, tests, manifests, and contract
snapshots.

Use the independently authored holdout corpus as the primary retrieval-quality
signal. The frozen target-aware synthetic unseen corpus is a deterministic
diagnostic for ranking regressions and cohort balance; because its expected
paths informed its construction, it is not evidence of real-user query quality.
Keep target paths aligned with verified source relocations without changing
their semantic targets or thresholds. Preserve queries for pure relocations;
when an API is retired, explicitly document any query migration needed to remove
a deleted type name or contradictory architectural premise. Such migrated cases
are regression evidence, not a new blind evaluation. Structural ranking
aliases preserve layer preferences for module providers and shared libraries;
search results still name their current physical owners.

The email template cases follow the repository, command, query and persistence
configuration into `Modules/EmailTemplates`. They retain their original queries
and thresholds. In conversational role searches, naming the whole role and
subject can distinguish a general handler from variants with extra qualifiers.

The image-upload confirmation migration case now targets the consolidated
`InitialBaseline`, which owns `ImageAssets.IsConfirmed`. Its original query and
the corpus's 100% thresholds are unchanged. Explicit migration questions reuse
the primary migration role with one path identity match, so a baseline needs no
feature-specific filename. Schema-only questions retain their existing owner
ranking. This changes no rule counts or complexity budgets.

The `russian-prerender-html-tool` case now asks for Angular SSR route configuration
and targets `app.routes.server.ts`: the Russian-only HTML rewriting script was
retired in favor of genuine English/Russian prerendering. The generic shared-page
layout case now targets the active `FdPageContainerDirective` after removal of
the unused `FdLayoutPageDirective`; its question is unchanged. Case counts and
all quality thresholds remain unchanged. These migrated cases are regression
evidence for the current owners.

ADR 0058 retires `TokenStorageService`: ordinary browser credentials now live in
HttpOnly cookies. The two conversational session-storage cases, probe-3 token
storage case and security token-storage case now ask about non-secret session
metadata and legacy credential cleanup, targeting `AuthMetadataStorageService`.
Case counts, quality thresholds and ranking rules are unchanged. These explicit
query migrations test the new architecture and are regression evidence, not a
new blind retrieval assessment.

Explicit SSR/prerender route questions prefer the server-route composition
convention `*.routes.server.ts`. The structural role requires an explicit SSR/prerender
query term, server/route candidate identity and a matching query identity. Ordinary
client routing, SEO-only questions and tests do not acquire this role. Node and
the read-only .NET reader consume the same declarative policy.
This replaces the overly broad generated-utility affinity, which could promote
an unrelated language helper for an HTML-generation question. The explicit
generator role and ordinary utility role remain; the rule-count budget is unchanged.

Queries for the user entity repository prefer `UserRepository` over repositories
for related login events. The shared declarative role requires all three user,
entity and repository concepts, an exact `UserRepository.cs` filename, and no
login, session, event or audit intent. Explicit related-data queries retain their
own candidates. The existing frozen control corpus and quality thresholds remain
unchanged; this is a ranking regression repair, not new blind quality evidence.
The equivalent `compile` and `compiles` expansions share one rule, keeping the
combined normalization and ranking budget unchanged.

Context discovery is advisory. Run `wiki.ps1 policy` for deterministic
repository obligations and use an evidence bundle when those obligations need
an auditable task handoff.

HTTP matches come from the generated literal attribute-route catalog. Test
matches use `rg` to preselect semantic/path candidates, then read and rank only
those test sources; environments without `rg` retain the complete-scan fallback.

Frontend API discovery is strongest for direct literal calls. When a feature
service inherits request helpers or composes endpoint suffixes through a base
URL, a zero-result API query is inconclusive; inspect the service and its tests
directly.

Conversation-style questions also use bounded subject-name and explicit layer
affinity. Unknown compound identifiers produce low-confidence candidates with
`unmatched-query-identifier`; this is a retrieval limitation, not proof of absence.

MCP distinguishes how Wiki selects tests from a request to locate those tests.
Graph-only test planning recognizes `.test.mjs` and `.test.cjs` consumers as well
as JavaScript, TypeScript, C# and PowerShell tests. To explore a module first,
set `navigationOnly` and inspect `moduleContracts.links` for consumers and tests.
An unambiguous filename or stem can anchor a plan without an explicit path.
For planning requests with an exact `plannedPath`,
`get_development_context` reports its brief and test-plan inputs in
`planningScopePaths`. A file anchors the scope, including workspace files such as
`Dockerfile` and `.slnx`. A directory keeps only matches inside that directory
and provides runnable checks when the query asks for tests. Ranked search results
remain available for navigation. An explicit flow request can add paths reachable
from the starting scope through indexed links. Run the listed test commands to
establish execution evidence.

Absolute paths inside the configured checkout use the same scope as their
repository-relative spelling. Module `Presentation` paths contribute the `Api`
layer to the MCP context.

For a committed change, provide both `baseRevision` and `headRevision` to
`get_development_context`. The `git-range` route uses the committed diff and
runner manifests. An explicit `plannedPath` narrows that plan. Without a path,
the diff supplies the scope shown in the response.

## Compact lookup and exact identities

Use `wiki.ps1 context -Query '<question>' -Compact -Format Json` for a single
bounded list instead of repeated legacy categories. The SQL compact view has
a 12000-character budget and reports omitted candidates; with room for more
than one result it includes a test lead when this does not displace the only
representative of a requested scope. `output.missingScopes` reports uncovered
scopes when the candidate limit is insufficient. If the character budget cannot
retain scope representatives, the command fails explicitly. Omit `-Compact` for
the unchanged full response schema. Cached responses mark `cache.hit` and
`cache.storedTimings`: stored timings are not a fresh latency measurement.
SQLite cache reuse follows freshness validation and fingerprints the graph,
ranking policy and formatter; stale data cannot be authorized by a cache hit.

Exact file paths, filenames and stems precede fuzzy ranking. Multiple exact
names across different paths remain explicitly ambiguous. Physical module and
layer metadata derive from current project identities, including relocated
project folders. [Self-maintenance](self-maintenance.md) checks this projection
and repairs deterministic drift through the existing writer.

Exact compound declared symbols precede fuzzy filenames. PowerShell synopsis
text is indexed as command identity, making a tool's purpose searchable in its
documented languages without adding query-specific ranking rules.
The workflow classifier and test planner have English and Russian synopses
that identify their responsibilities in conversational searches. Contextual
expansions require a match in each term group. A pipe separates alternatives
within one group, such as commit or resume for task-session lookups. The same
policy and parity checks cover the Node and .NET readers.

Read-only facades reuse an exclusively locked checkout per HEAD and requested
scope. Changed overlays reset the private checkout and apply the current files;
obsolete untracked files are removed. A fingerprint recheck rejects concurrent
source changes during preparation. `ScopePath` and `ProposedPath` both constrain
the overlay. Verbose snapshot stage timings separate preparation from lookup.

The maintenance regression corpus records audit-driven cases, not a new blind
holdout. Keep independently collected answer-quality questions separate from
ranking tuning. Semantic retrieval remains an experiment to evaluate against
this lexical baseline, not an implicit provider dependency.
