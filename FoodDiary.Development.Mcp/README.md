# FoodDiary Development MCP

Local stdio MCP server for stable `.llm-wiki/wiki.ps1` analysis and bounded
task verification. Discovery remains read-only; separate check/cancel tools
operate on owned evidence and jobs without replacing source-of-truth checks.

CLI context selection and MCP share `Wiki/SqliteContextSearchReader.cs`; the
existing CLI reader project links that source and the two result contracts.
Node remains the only SQLite writer. CLI output retains candidate features
from the indexed feature table. Ranking confidence expresses separation
between candidates; a request for both frontend and backend is explicitly
ambiguous and requires inspection of both parts.

Identical concurrent command cache misses share a bounded execution gate.
Cancelling a waiter does not cancel the running command; if its owner cancels
or fails, a remaining waiter retries through the same timeout safeguards.
Queries and path payloads are not written to telemetry.

Run `node scripts/ai/wiki-feedback.mjs report 30` from the repository root
to compare Codex usage across local worktrees. The `usage` section counts
external discovery calls by tool and pseudonymous session, with call duration,
outcomes, cache attempts and retrieval warnings. Cache hits and misses count
in-memory MCP command lookups. One call can use several cached commands.
Use `errorCodes` to separate failed calls such as `snapshot_changed` from
timeouts. Older snapshots contribute to `unclassifiedErrors`. A partial
response can have several `componentFailures`, counted once per component
per call. A failed graph refresh is listed separately from context search.
Unknown categories map to `other`. No exception text or file path is recorded.
`unexpectedErrors` groups unexpected failures by a fixed exception family.
`invalid_context_input` identifies a blank intent or query. The `snapshot-retry`
stage counts navigation calls that entered recovery after a workspace change
and measures time spent on the extra attempt, including the settling delay.
`graphRefreshErrors` classifies partial responses by the refresh failure code.
The optional `stages` section reports calls, total, maximum and mean
milliseconds for each measured stage. Repeated work within one call is
combined first. Compare `plan-snapshot`, `plan-cache-wait`, `plan-queue`
and `plan-process` to locate slow test planning. Compare `graph-wait`
(within one server) with `lockWait` (across writers). Successful Node
builds report phases inside `graph-process`. These overlap and must not
be summed. A missing stage has no observations, including from older servers.
The PowerShell disk cache is separate. A session marked `process` has no usable thread ID and can
span chats. Confirmed gaps require the separate feedback step in `AGENTS.md`.
The `truncated` count includes each call once. `flowTruncated` and
`contractsTruncated` can overlap. `compactContractsFiltered` counts calls
where compact navigation hid dependencies of an exact declaration. These
calls can also have sampling limits. `unclassifiedTruncated` covers older
snapshots that recorded only the combined count.
`contractLimits` counts each reason at most once per call. For example,
`tests` means a link has additional tests and `links` means some contracts
are outside the sample. A response can have both limits.
The [feedback guide](../.llm-wiki/workflows/query-context.md#review-confirmed-lookup-gaps)
describes retention and attribution.

Server status distinguishes `generationFreshness` (complete generator check)
from `deepFreshness` (verification receipt) and the search result's `fresh`
(exact graph snapshot). `lastGenerationCheckAtUtc` identifies the last complete
generator check. Missing evidence remains unverified. Only `verify-full` records
the full verification receipt after a matching complete generation check;
affected checks retain their scoped result without promoting that state.

## PowerShell prerequisite

Set `cwd` in the project `.codex/config.toml` to the absolute checkout directory.
This checkout uses `cwd = "D:/FD"` for both Development MCP and Angular CLI.
When the checkout moves, update both values to the new absolute path. Codex
resolves the launcher under that working directory. A relative or missing `cwd`
depends on where Codex itself launched and fails the repository diagnostic.
Run `node scripts/ai/development-mcp-diagnostics.mjs` to validate the configured
launcher, initialize the actual server, list its tools and call server status.
The probe starts its own bounded connection and may build stale MCP outputs.
Check `get_server_status` through the connected chat as well. A stale connected
process needs a client-driven MCP refresh. Restart Codex Desktop and reopen the
chat if the installed client cannot refresh the loaded connection. Confirm the
new `processId` and `runningCodeIncludesWorktreeChanges` in the chat's status.

When the connected server points at a different worktree, run this from the
target checkout to follow a group of related handlers in its own graph.

```powershell
node scripts/ai/development-mcp-diagnostics.mjs --navigate "GetDiaryStatisticsQueryHandler BillingAccessService BillingSubscriptionActivation"
```

This one-shot client starts the configured launcher in the checkout containing
the script. It verifies the server root and source fingerprint before sending
one compact `get_development_context` request with `navigationOnly`. Read
`context.data.partialSuccess`, `componentErrors` and `moduleContracts` before
using the links. An explicit `--planned-path <file>` restricts the search.
For backend work without frontend dependencies, first prepare the projection
with `./.llm-wiki/wiki.ps1 graph-build -BackendOnlyRefresh`, then supply the
backend file. With no navigation option, diagnostics still check the desktop
configuration. Neither mode changes the connected chat.

Wiki commands require PowerShell 7 (`pwsh`) on the launching process's `PATH`.
Locally, the process tests marked `PowerShellFact` are skipped with a
reason when `pwsh` is missing or older than version 7. Other tests still run.
CI (`CI=true`, `CI=1`, or `GITHUB_ACTIONS=true`) does not skip these tests.
The availability probe is cached per test process; unexpected startup errors
and timeouts remain failures.

The Windows MCP launcher uses `powershell.exe`, so server startup and status
calls can succeed without `pwsh`. Codex and an IDE can also inherit different
`PATH` values. After installing PowerShell 7, restart the IDE and test runner.

The server starts PowerShell on demand. After a successful brief it can keep
one fresh process ready for up to a minute. That process waits for one request
before loading repository scripts, then exits. It shares the existing command
limit and is discarded on a checkout change or server shutdown. Commands never
share a PowerShell session. Status and navigation do not prime the process.

For scoped compact briefs with separate test planning, the server uses its
in-memory cache and rechecks the Git snapshot after planning. A new server
recomputes these briefs. Standalone Wiki commands keep their own cache.

## Tools

Wiki path arguments accept repository-relative paths and absolute paths inside
the configured checkout. Results use repository-relative paths. A path outside
the checkout produces `invalid_repository_path`.

- `get_change_context` wraps `wiki.ps1 brief`. It returns runnable test selections
  in `focusedChecks` alongside test paths and planner warnings. `requiredChecks`
  contains policy-mandated checks. Compact output can limit the focused commands
  and reports that through `focusedChecksTruncated`.
- `trace_backend_flow` wraps `wiki.ps1 trace`. Compact and detailed responses
  include `data.writeGuarantees` for structured backend traces.
- `get_test_plan` wraps `wiki.ps1 test-plan`. Supply both `baseRevision` and
  `headRevision` to plan tests for a committed diff without overlaying working
  changes. Explicit `changedPaths` take precedence over automatic diff selection.
  `plannedPaths` can scope a plan before any files change and are combined with
  `changedPaths` when both lists are supplied.
  A clean plan without `baseRevision` reports that compatibility is unavailable.
- `get_development_context` ranks navigation candidates through the in-process
  SQLite FTS projection, then runs a compact brief and test plan concurrently.
  Supply `query`, `intent` or both. A single value serves as both search text
  and task description. Explicitly blank values and requests without either
  field return `invalid_context_input` before Git or SQLite runs.
  Use `navigationOnly: true` for a first look. It skips both planners, checks
  the complete worktree snapshot and returns three ranked hits in compact mode.
  If that snapshot changes during a lookup taking less than 30 seconds,
  navigation can retry once after Git reports a stable snapshot. Recovery
  shares a 45-second budget with the original lookup. After a longer lookup
  or a failed graph command, or when a publication overtakes the Git scan,
  navigation can spend up to three extra seconds reading a graph already
  published for the new snapshot. This read-only retry cannot start a build.
  If a retrying writer settles on a newer version, navigation uses only the
  results read against that version. A conflict with the final independent
  Git check still returns `snapshot_changed`.
  A stale graph can still trigger a refresh. A complete revision range takes
  precedence and always returns the normal plan.
  If the type and member are known, try `WikiQueryService.GetDevelopmentContextAsync`.
  This ranks a matching file with the declared member first. A file-only match
  may still need source inspection for inherited members or record properties.
  Follow up with a file path to anchor planning. Repeating a small query can
  reuse query terms under the same policy. Reusing the ranking also requires
  current SQLite metadata, a matching worktree and a complete projection for
  the requested language. Each sequential lookup still verifies Git at the end.
  Concurrent full checks already waiting when a scan starts can share its result
  while the watcher generation and HEAD remain unchanged. A later request needs
  a new scan. Failed or cancelled scans leave no snapshot to reuse.
  A unique, unambiguous filename or stem such as `CreateMealCommandHandler`
  bounds an unscoped plan to that source. Alternative lexical matches stay
  visible in `expandedScopePaths`. Explicit paths and flow requests retain
  their own scope.
  Start with a symptom and the affected features. For a general question,
  up to four eligible code candidates seed the contract lookup independently
  of client and documentation hits. For exact files, inspect
  `exactFileNameMatch` when present. A false value describes the ranked
  candidates only. Inspect `moduleContracts.links` for declaration owners,
  consumers from other modules, jobs, read models and tests. For example, follow
  `IRecentItemUsageRecorder` from RecentItems to the CreateMeal and UpdateMeal
  handlers in Meals. Verify each link before adding paths to a plan. The reader
  hashes the contract index while reading links in a verified SQLite snapshot.
  A stale index discards the links even if the filename, size and modification
  time are unchanged. The reader reports ambiguous definitions
  and returns up to six of `matchingContracts`. Broad lookups sample up to four
  paths each for consumers, implementations and owner references, twelve
  `consumerAreas`, two direct tests and two `handlerTestPaths`.
  A single seed pointing at a module interface declaration raises the first
  three path limits to eight for that interface. An exact module declaration
  (including commands and DTOs) gets up to eight direct tests. Handler tests
  can use spare slots in this ten-test sample, up to eight per group.
  A test request naming one module operation also gets this test budget for
  that operation when the search includes callers. Naming multiple operations
  keeps the broad limits. A named test suite takes priority even when it lives
  outside the modules that use the contract. A matching service or feature
  name can promote its suite, including integration tests. Only tests with
  indexed references qualify.
  When sampling, tests that reference a seed handler take priority, followed
  by tests of named handlers and handlers in the requested module. The
  sample spans different consumer areas and favors test paths that earlier
  links have not shown. Counts still include all known tests for each link.
  In a broad search, direct calls from different candidates get space
  before more ports from the same caller. This includes `Access.Contracts`
  and command or query links backed by an indexed reference from the
  owner's matching application handler. Consumer samples keep the first
  matching seed, then explicitly named callers and other seeds. They favor
  requested modules and implementations and cover different areas. Remaining
  slots favor consumers not shown for earlier links over repeated paths.
  `ownerReferencePaths` and `ownerReferenceCount` report uses within the
  declaring module separately from external consumers.
  Queries and repositories can lead to models under the module's
  `Contracts/Models` when other modules consume those models. Compact
  navigation from an exact model declaration also keeps directly referenced
  models from the same module.
  For same-named server and generated client DTOs, inspect up to four
  `moduleContracts.generatedClientReferences` for model imports and client
  use sites. The two declarations remain ambiguous. Confirm the endpoint
  and generated API method before assuming a runtime connection.
  For module ports, inspect `implementationPaths` for indexed inheritance
  evidence, including local implementations. A handler may reach a foreign
  participant through one uniquely implemented service in the contract owner's module.
  Looking up that interface directly also follows this single hop. This works
  for module ports and a named interface under the module's Application folder.
  An internal interface can start the lookup without becoming a public contract.
  Interfaces on the same class can serve independent use cases. Check which
  methods each consumer actually invokes before changing the scope.
  Follow `via` from the source to that service, then inspect the link's
  declaration and implementations. For example, `CleanupDeletedUsersCommandHandler`
  leads through `IUserCleanupService` to `IUserDataPurgeParticipant`.
  The separate `DeleteUserCommandHandler` references `IUserSessionRevocationService`.
  Never infer that the two handlers run together. `transactionCalls` samples
  at most six indexed call sites in the selected files. Check the method body
  before inferring transaction coverage or execution order. Missing type
  evidence on older graphs leaves direct contract navigation available.
  These hints do not expand the edit or test-planning scope.
  For a unique exact contract file, compact navigation keeps the links
  declared in that file and links reached through its implementation.
  For broader navigation it favors specific operations over incidental IDs
  such as `UserId` when the sample cannot cover every consumer area.
  Name the ID explicitly or anchor its declaration to keep it in view.
  A sample consisting solely of common IDs stays visible.
  When compact navigation omits dependencies,
  `truncated` is true and `matchingContracts` retains the original count.
  `compactOmittedLinks` counts the sampled links recoverable by passing
  `includeDetailedContext: true`. Path limits in `truncationReasons` describe
  the visible links. Scope limits such as `links` still apply to the full lookup.
  For a list of source names, broad navigation can follow up to twelve
  matching sources instead of stopping at the first four. The six-link
  sample favors distinct operations across callers. When present,
  `additionalContractSymbols` names up to six contracts outside that
  sample. Look up a symbol directly to see its consumers.
  Handler lookups still show the specific contracts the handler consumes.
  Compare `consumerCount`, `consumerAreaCount`, `testCount` and
  `handlerTestCount` before assuming a list is complete. These static
  references are examples. Inspect the test behavior before claiming coverage.
  Check `truncated` and use `./.llm-wiki/wiki.ps1 contract-consumers -Query IRecentItemUsageRecorder`
  for a wider list.
  The Node writer indexes the navigation keys in `module_contract_edges`
  in the same transaction as the source documents. After a snapshot conflict,
  the writer can retry once after rollback if the new fingerprint has settled.
  A repeat conflict still fails. Use `runtimeGuidance` and `indexGuidance`
  in server status to distinguish running code, generated content and full
  verification. SQLite freshness is checked on each lookup.
  An explicit file bounds `planningScopePaths` and selects the ordinary planner
  with executable commands. Workspace files such as `Dockerfile` and `.slnx`
  use their file identity. An explicit directory bounds planning to the directory
  and its indexed matches. Test requests in that scope use the ordinary planner.
  A flow query can add paths reachable from the scope along indexed links.
  Unscoped discovery and directory exploration use the fast graph plan. The tool
  accepts the projection only for the exact Git/worktree fingerprint. A caller
  waiting on a missing database or snapshot mismatch can reuse a complete projection published
  by another session. While queued it checks for a committed SQLite fingerprint
  with increasing delays from 250 ms up to four seconds, at most 32 times.
  A change lets the caller recheck Git and run its own query before the
  original writer command exits. The server releases its writer gate before rechecking
  the snapshot or ranking each caller's results. Inspect the `context-search`
  stage `graph-wait` to separate time waiting for publication from SQL reads.
  The writer and queued readers compare the same published fingerprint
  with their own SQL and Git results. If a save overtakes publication, each
  checks for 200 ms of stability and allows one more refresh within a 30 s
  retry budget, provided less than 90 s has elapsed. The server returns an
  explicit partial result with a recovery action if SQL remains unavailable or
  returns no scope. It never invokes the JSON trace automatically. It refreshes
  the fingerprint between phases and rejects the result if the snapshot changed.
  Mixed implementation-and-test queries keep production retrieval and add test
  evidence; test-only queries retain the `Tests` route. Flow queries also return
  `flowScope`: bounded source-name searches plus indexed type references,
  interface implementations/consumers, and mediator dispatch links. The same
  exact snapshot is required for each read. Ordinary client/server navigation
  keeps ten paths; requests with tests or background jobs allow twelve.
  With `navigationOnly` and a planned file, `expandedScopePaths` can also include
  files named in the query among the first ten lexical candidates. These follow
  the flow paths within the twenty-path limit. For example, naming a compound
  stem such as `code-graph-inputs` keeps the implementation visible alongside
  a test returned by the graph. These hints add no links to `flowScope`.
  The walk schedules each file once across up to sixteen files. Compact
  output preserves an incoming link per discovered target before adding
  more evidence within the forty-link limit. `missingStages` and
  `truncated` expose discovery gaps and budget limits.
  Supplying both `baseRevision` and `headRevision` uses committed Git evidence.
  Without `plannedPath`, the committed diff supplies `planningScopePaths`.
  The response marks this route as `git-range` and provides the ordinary test
  plan for that revision.
  Name-based graph relationships are leads to inspect, not proof of execution.
  Infrastructure-layer coverage includes host-registered SQL read projections
  in `FoodDiary.ReadModel.Composition`, whose scoped guide defines ownership.
- `get_server_status` reports repository, Git HEAD, Wiki, index presence, and
  runtime identity (PID, process start, startup HEAD, build HEAD/source
  fingerprint, assembly MVID/hash, and build timestamps).
  It also reports the in-process query-cache hit rate and entry count, active
  and queued PowerShell commands, completion/failure/cancellation/timeout
  counters, bounded per-command p50/p95/maximum timings, and matching stage
  timings for request serialization, queue wait, process round-trip, and result
  processing.
  `runningCodeIncludesWorktreeChanges` compares the running build with the
  current MCP sources. Wiki index freshness is `verified` only when both source
  and index fingerprints match the receipt from a successful full Wiki verify.
  The MCP and receipt writer load the same
  `.llm-wiki/policies/query-indexes.json` manifest, so topology, privacy,
  frontend, domain, contract, quality, and catalog dependencies cannot silently
  fall outside the freshness proof.

The server also exposes `get_next_task_action`, `get_task_diagnostics`,
`collect_task_runtime_diagnostics`, `verify_task` and `cancel_task_check`. Verification starts one existing canonical
Wiki check and returns an owned job identity. Poll diagnostics rather than
restarting after a client timeout. Check/cancel annotations and result envelopes
explicitly report writes; discovery and diagnostics remain read-only. The worker
enforces command policy, exclusive evidence ownership, bounded output/time,
process lifetime identity and source freshness. Failed, cancelled, interrupted
and stale jobs never count as passing proof. See `docs/ai/AI_DEVELOPMENT.md`.

The server does not expose generation, delivery, repair, arbitrary shell commands
or source edits. Wiki output remains derived navigation: callers must verify
change-sensitive conclusions in the referenced code, tests, ADRs, current docs,
and scoped `AGENTS.md` files.

The hosted executor schedules passive WAL checkpoints after incremental
graph refreshes. The Node writer commits the complete snapshot before replying.
Each executor runs at most one checkpoint at a time and cancels it on shutdown.
Standalone tools keep SQLite's default checkpoint policy.

`get_development_context` reads the existing SQLite FTS projection through an
in-process, read-only `Microsoft.Data.Sqlite` reader. A fresh, non-empty result
is the primary source of expanded code scope and avoids the legacy trace
subprocess. The Node graph manager remains the only writer. It publishes the
complete Git/worktree content fingerprint transactionally and rolls back when
the worktree changes during a build. Missing, stale, invalid, locked, or empty
local graph state produces `context_search_unavailable`, preserves any explicit
`plannedPath` as bounded scope, and describes how to rebuild, retry, or refine
the query. `trace_backend_flow` remains available only as an explicit tool.

Both the Node and MCP readers consume
`.llm-wiki/policies/context-search-ranking.json`. Routing counts appear in
runtime telemetry as `context-routing/sqlite-primary` and
`context-routing/sqlite-unavailable`; historical `json-fallback` events remain
readable for the retirement audit. SQLite query timing appears as
`context-search/in-process-sqlite`. `get_server_status` also derives refresh
attempt/success/failure counts, the current SQLite-primary streak, unavailable
count/rate, and the frozen fallback-retirement evidence. These aggregates do not
expand the persisted event envelope with queries, paths, or payloads. ADR 0014
records the fallback retirement decision. Git-backed source, tests, policies,
ADRs, and scoped instructions stay authoritative regardless of retrieval route.

The context-search corpus evaluator uses one read-only SQLite transaction per
corpus. It validates the expected worktree fingerprint against metadata from
that snapshot and reuses its document count while evaluating the ordered cases.
Its private, non-pooled connection uses an on-demand page-cache target of 64 MiB
and is disposed after success, failure or cancellation. Concurrent graph updates
cannot mix metadata and candidates from different versions; the next corpus
opens a new snapshot. Interactive searches retain their per-request connection
and freshness checks. The `context-search/in-process-sqlite-batch` stage includes
preparation and cleanup; per-case timings measure search inside the snapshot.

Candidate recall uses the compact projection's path column while sorting FTS
matches, then reads source documents only for the bounded record/distinct-path
pools. Weighted identity recall also applies its limit before document reads.
Minimal SQLite projections without the compact table, and missing compact rows,
retain their original FTS path evidence. SQL parameters and ranking policy are
unchanged; interactive and corpus queries share this selection code.

MCP queries request JSON from the Wiki. This enables its snapshot-keyed query
cache; repeated requests against the same Git HEAD and worktree avoid repeating
expensive discovery. The MCP adds a bounded two-minute in-memory layer above
the Wiki disk cache, keyed by the same Git/worktree fingerprint plus the exact
command arguments. It retains at most 128 successful results, refuses payloads
larger than 1 MiB, and never caches failures or cancellations. The standalone
`get_test_plan` remains comprehensive,
while the aggregate context deliberately uses the fast graph plan to stay
within interactive tool timeouts. Its compact brief skips the embedded full
test-plan calculation because the aggregate already requests that plan in
parallel. JSON graph traces return the validated probe directly instead of
executing the same graph query a second time.

Large and Unicode-rich intents/path lists are serialized to a temporary JSON
request file instead of being placed on the Windows command line. Tool results
use MCP `structuredContent`; warnings, paths, and checks are read from the JSON
structure instead of regex-scanning serialized JSON. Compact results are the
default for trace, test-plan, brief, and aggregate tools. Use
`includeDetailedContext` for complete structured data or `includeRawOutput` for
raw diagnostics.

Compact results preserve both graph and semantic trace contracts, including
handler locations, mapped HTTP presentation evidence, and related tests. Fast
test plans retain their required/recommended paths and confidence; an empty
discovery is not evidence that verification can be skipped. CI workflow changes
select the build workflow architecture guardrail in both test-plan routes.

For a quick exact-symbol lookup, start with `trace_backend_flow`. Use
`get_development_context` when a change brief and verification scope are needed
together. Inspect `get_server_status` before diagnosing missing or stale context.
If the client does not list the ten tools, distinguish client registration from
server health by testing the stdio launcher; a healthy standalone process does
not prove that an already-open client loaded the project configuration.

An unmatched PascalCase identifier in the fast backend trace returns `status: no-match`,
warnings, and recovery steps, preserved in compact output and the MCP text
summary. It does not claim the feature is absent. Natural-language queries and
explicit full traces retain their semantic source scan. Snapshot/index failures
remain errors rather than no-match results.

### Reading write guarantees

Use an exact module request or its conventional handler name, for example
`CreateMealCommand` or `CreateMealCommandHandler`. The reader checks the worktree
fingerprint in a read-only SQLite transaction, then follows direct Roslyn
base types for a single declaration. A handler also needs a mediator edge.
`path` and `line` point to the request. The contract describes the mediator
policy in `Shared/FoodDiary.Application.Runtime/Common/Behaviors/CommandTransactionBehavior.cs`
and ADR 0052. Inspect the handler for explicit transactions and external calls.

| Marker | Commit owner | Replay |
| --- | --- | --- |
| `ICommand<T>`, `ITransactionalCommand` | Outermost command pipeline saves pending changes | No pipeline receipt |
| `IAtomicCommand` | Atomic executor owns the retriable handler and save | No pipeline receipt |
| `IIdempotentAtomicCommand` | Atomic executor | Durable receipt only when `Operation` is present |
| `IRequiresTransaction` | Caller supplies a live transaction | Caller-defined |
| `IStagedCommand` | Caller saves staged changes | Caller-defined |
| `IIndependentlyCommittedRequest` | Request owns explicit commits, possibly per item | Inspect request |
| Unmarked `IRequest<T>` | Unknown | Unknown |

The result includes up to eight test links. Method annotations such as
`[WriteGuarantee("CreateMealCommand")]` produce `write-guarantee` links at the
attribute line, including HTTP integration tests that never reference the CLR
command directly. Lower-priority `symbol-reference` links are navigation hints.
`testsTruncated` indicates additional matches. An empty list leaves coverage
unknown. No tests run during tracing. Missing, stale, conflicting or ambiguous
evidence yields an explicit `unknownReason` without guessing from the name.

Development-context evaluation cases can require a maximum expected path rank,
exclude path prefixes from the top three results, and require named selected
test paths. The default evaluation runs the practical corpus and its separate
paraphrases as well as the original bundle corpus. Generic `frontend` wording
does not imply Wiki-tool intent; Russian batch wording expands to batch/bulk,
without inferring dispatch behavior.

The command executor admits at most three PowerShell queries at once and caps
each stdout/stderr stream at 8 MiB. Cancellation, timeout, and output overflow
terminate the complete command process tree; corrupt JSON query-cache entries
are removed and recomputed instead of being returned as successful output.

## Run

From the repository root:

```powershell
./scripts/Start-FoodDiaryDevelopmentMcp.cmd --build-if-stale
```

The launcher binds the process to the worktree containing the launcher and sets
`FOODDIARY_REPOSITORY_ROOT` explicitly. A different validated worktree can be
passed as the second argument. All protocol traffic uses stdout; host
diagnostics use stderr.

The registered client uses `--build-if-stale`. The launcher fingerprints the MCP
project and shared build inputs, rebuilding only when the output is absent or no
longer matches those inputs. It publishes the output to an immutable temporary
runtime keyed by that source fingerprint. Concurrent and repeated clients reuse
the same runtime, so they do not lock shared `bin` output and disconnected
clients do not accumulate one directory per session. Active runtimes hold a
shared lock; old fingerprints and legacy session directories are removed only
after the lock can be acquired exclusively. The repository registration marks this server as
optional and allows 120 seconds for startup. If tools are absent, inspect the
client startup diagnostics and test the configured launcher directly; optional
registration allows unrelated repository work to continue after startup failure.

The trusted-project `.codex/config.toml` registers this server for Codex. After
changing MCP sources, refresh the client's MCP configuration or restart the
desktop app or extension. Call `get_server_status` from the reopened chat and
confirm `runningCodeIncludesWorktreeChanges` before relying on its Wiki context.

Development-context output adds `suggestedStartingPaths` (the first three scope
paths, with an explicit planned path first) and `additionalCandidatePaths`.
These partition the existing ranked navigation scope; they do not certify
relevance or change the full scope used for test planning. `scopeInterpretation`
explains that candidates are not confirmed edits or a complete dependency chain.
Compact output preserves the partition of its bounded scope. Semantic trace
compaction preserves depth, limitations, and unresolved dependency names when
provided by the source scan; the normal MCP trace remains the fast indexed route.

Semantic trace compaction also preserves bounded `nestedDependencies` and its
truncation flag. Each entry identifies its parent implementation and distinguishes
source candidates from unresolved dependencies. The source scan expands one
primary-constructor service hop; the normal MCP fast route is unchanged.

Development-context `retrievalAssessment` distinguishes ranked candidates, an
ambiguous leader, a low-confidence leader, and unavailable fresh retrieval.
`retrievalWarnings` makes weak evidence explicit without treating it as an
execution failure or proof that a requested feature exists or is absent.
For a list of two to twenty PascalCase C# names, use spaces or commas.
The `.cs` suffix is optional. Each name gets a separate exact filename
lookup even with a single planned C# file. Module and directory filters
keep their existing scope. Navigation can show up to twenty paths for a
list without expanding the test plan. A small score gap between two named
production files can support medium confidence when every name resolves
uniquely. Missing names, duplicate filenames, unexpected alternatives and
cross-layer queries retain their normal checks.

Explicit guidance questions recall long agent guides by named subjects in
their body, with a bounded candidate pool, before applying the shared ranking.
No provider names or evaluation case IDs are embedded in the rule.
Requests covering both frontend and backend report `multi-layer-request` with
low confidence because one ranked file cannot establish both flows.

Conversation-style questions use shared bounded subject and layer affinity in
Node and .NET. An unmatched explicit identifier lowers candidate confidence with
`ambiguityReason=unmatched-query-identifier`; callers still receive candidates
and must inspect sources. This does not turn a retrieval result into a feature
existence claim. Cross-layer evaluation requires both client and server sources.
