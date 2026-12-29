---
id: workflow-test-plan
kind: workflow
status: current
title: Generate a change-aware test plan
summary: Select focused tests, required commands, and behavior/risk scenarios from the current diff.
tags:
  - workflow
  - testing
  - planning
sources:
  - .llm-wiki/tools/LlmWikiFrontendTestRunner.ps1
  - docs/ai/AI_WORKFLOW.md
  - .llm-wiki/tools/LlmWikiNativeCompilation.ps1
  - .llm-wiki/tools/LlmWikiNativeTestDiscovery.ps1
  - .llm-wiki/tools/LlmWikiTestSourceScanner.cs
  - .llm-wiki/tools/Test-LlmWikiNativeTestDiscovery.ps1
  - docs/TESTING_STRATEGY.md
  - FoodDiary.sln.DotSettings
  - .llm-wiki/tools/Get-LlmWikiTestPlan.ps1
  - .llm-wiki/tools/Get-LlmWikiGraphTestPlan.ps1
  - .llm-wiki/tools/Test-LlmWikiGraphTestPlan.ps1
  - .llm-wiki/tools/LlmWikiSourceInventory.ps1
  - .llm-wiki/tools/Test-LlmWikiTestPlanPrecision.ps1
  - .llm-wiki/tools/LlmWikiModuleTestRoots.ps1
  - .llm-wiki/tools/LlmWikiProjectLookup.ps1
  - .llm-wiki/tools/Test-LlmWikiProjectLookup.ps1
  - .llm-wiki/tools/Test-LlmWikiToolStartup.ps1
  - .llm-wiki/tools/Get-LlmWikiCoveragePlan.ps1
  - .llm-wiki/tools/LlmWikiVerificationReceipts.ps1
  - .llm-wiki/tools/Manage-LlmWikiVerificationReceipts.ps1
  - .llm-wiki/policies/change-policies.json
---

# Generate a change-aware test plan

Wiki-only index maintenance does not infer product EF checks from ambiguous
index vocabulary. Explicit database intent and mixed product/Wiki paths retain
the required database checks.

Specs under `projects/fd-webmcp` use the library's `test:ci:webmcp` script and
`fd-webmcp` test builder. A mixed frontend plan groups every selected spec under
its own project's command and gives each command a unique check ID. A passing
`npm run verify` satisfies checks for the complete test suites it calls directly
in `package.json`, including the WebMCP suite.

An explicitly frontend-only slice omits unrelated .NET test candidates.
Production C# declarations drive the C# consumer build heuristic. For a
stylesheet-only iteration the complete frontend verify command is marked as a
publication regression check; focused local checks do not replace that gate.
HTML/SCSS/CSS paths also resolve their colocated component specs in the fast plan.
Playwright specs under `e2e/` use their owning browser configuration. An exact
web-guidance spec uses the unfiltered platform command when its narrower
npm alias uses the same configuration with a title filter. If a client smoke
spec contains network-audit cases excluded by the smoke configuration, the
plan lists the smoke and network-audit commands as separate subsets of the
same file. An explicit `e2e/client-live` spec yields the opt-in suite command
and a warning that the runner accepts no spec argument.
The ordinary test plan selects existing JavaScript tests that import `node:test`
and emits a focused `node --test` command. This covers explicit test files and
tests in the changed module's directory that match its filename. It also
checks relative imports in tracked Node tests, including tests in other
directories. Explicit paths define the change scope. Otherwise the selected
Git diff supplies paths, including changed tests when only a working-tree
base revision is supplied. Intent-only assessments keep their reviewed scope.

Changed tests rank first. When distinct eligible changed tests already fill
the limit, the planner skips the lower-priority repository test scan. It
still evaluates policy and looks for production consumers. One confirmed
identifier is enough per consuming project. Generated migrations are checked
last and can still establish a dependency. Use `-Verbose` on the planner
script to see the phases and the candidate, parsed file and project counts.

Existing standalone `Test-*.ps1` checks under `.llm-wiki/tools` or `scripts`
use `pwsh -NoProfile -File`. The planner also selects existing same-directory
companions for the implementation verbs supported by the fast graph plan.
An existing test project explicitly changed or planned in scope gets its own
required `dotnet test` command.
The Recipes Domain Tests Stryker configuration selects
`node scripts/ai/verify-nutrition-mutation.mjs`. The wrapper runs the
repository-pinned Stryker tool against the configured recipe mutation patterns
and test filter. Restore the local .NET tool if needed before execution.

A historical plan verifies focused test paths, Node imports, Angular and
Playwright manifests, and .NET test projects against the selected Git commit.
When the committed Angular manifest supplies the legacy non-watch `test:ci`
script and a project test builder, the command passes that project explicitly.
Missing or ambiguous runner evidence appears as a warning. Historical checks
remain pending. Run the
generated commands in a checkout of the selected revision. Verification
receipts and request-scoped executed checks apply to worktree plans. Runtime
prerequisites follow the commands in the plan.
A passing unfiltered `dotnet test <project.csproj>` satisfies the plan's
type-filtered commands for that same project.
Passing execution of a plain npm script such as `test:fixtures` also satisfies
`node --test` when the script runs exactly the same explicit test files and
defines no npm pre- or post-script.
Text output includes warnings about missing focused verification or baselines.
Ranking-policy changes select the .NET reader rejection tests alongside the
existing retrieval corpus and parity checks.

For worktree C# changes the ordinary planner rotates through the changed
declarations before giving a large suite another slot. Exact unit and
integration test filenames, references from the owning module and partial
test files naming the operation get priority within that source. For an
interface, a referencing test can also match its subject name. Record
structs and record classes contribute their actual type name. A matching
test for a static class can also qualify by importing its namespace and
calling a declared member, as happens with extension methods.
The native scanner also checks qualified `WriteGuarantee` attributes for
commands and their handlers, plus literal HTTP calls matching the controller
route and verb. Among matching HTTP suites it favors the controller's subject
and coverage of distinct endpoints. These links can surface integration tests
that never construct the handler. Computed URLs and unresolved route templates
still require source inspection. Directory order alone cannot establish a C#
test relationship.

Before executing a direct Docker-dependent test command, run
`pwsh -NoProfile -File scripts/Ensure-Docker.ps1` and require success before
starting the test process. Backend integration groups perform readiness before
restore/build automatically. See the Docker readiness section in
`docs/TESTING_STRATEGY.md` for deadlines, startup controls and diagnostics.

For Rider coverage, the solution team-shared runtime assembly filters live in
`FoodDiary.sln.DotSettings`, including `FsCheck*` to avoid the dotCover property-test
instrumentation failure. The `.sln` companion name also applies to `FoodDiary.slnx`.
CLI coverage needs explicit assembly filters; attribute and result-tree exclusions
do not prevent instrumentation. See the Rider section in `docs/TESTING_STRATEGY.md`
for personal-layer overrides and the verified diagnostic.

Discovery prunes build/dependency directories before walking them, preserves
hidden/system exclusions, and captures matching test text once per invocation.
Escaped symbol alternatives are prepared in bounded regex batches; selected
tests and their priorities retain whole-word, case-insensitive matching.
When a task brief supplies its current scoped frontend contracts, the planner
uses that input instead of issuing the same impact query again. Direct calls
still query SQLite, and caller-supplied data never enters the response cache.
For a full MCP plan with explicit worktree paths, the server checks its
in-memory cache first. After expiry or a restart, PowerShell can reuse a
pending plan from the Git checkout's query cache. It checks verification
receipts and their evidence before lookup. Executed checks, valid receipts
and mutable baseline refs bypass this reuse. The key includes the full
workspace content fingerprint, the catalog, symbol and frontend indexes,
the graph fingerprint when present and detected prerequisites. An incomplete
graph publication bypasses the disk cache. When both graph and marker are
absent, the planner can use a private SQLite projection of the indexes.
Changing the order of the same paths or rephrasing the objective can reuse
this plan. Proposed paths remain a separate input because directories can
select tests directly. The key uses the planner's rules for database,
dashboard, session, repository assessment, retry, parent traversal and bug
checks. A new entry omits the request text. The reply echoes the current
objective. Use `-Verbose` on the MCP bridge to see PowerShell cache hits,
misses and bypasses. MCP usage statistics count in-memory lookups only.
If the workspace or graph changes during planning, the planner skips the
write. CLI and revision-range plans keep their usual cache. The fast graph
plan is separate.

The test-plan diff checks the catalog, C# and frontend source hashes before
reading module ownership and .NET projects from SQLite. It ranks all matching
projects before selecting test commands. Git still supplies tracked and new
test files under the configured test roots. Before caching a new standalone
MCP plan, the server rechecks the snapshot including planner inputs. Those
extra dependencies do not expand the proposed changes.

`-Verbose` reports phase durations without changing JSON output.

`coverage-plan` also accepts exact Angular specs. It resolves their current
workspace project and existing `test:coverage:*` and `test:ci:*` package scripts,
using `--include` to constrain execution. Multiple Angular projects receive
separate plans. Request frontend and backend coverage separately; a frontend
spec does not imply a `.csproj` or a backend coverage build.

The fast graph plan recognizes `Test-*.ps1` scripts as tests and discovers an
existing same-directory `Test-<name>.ps1` companion for standard PowerShell
implementation verbs. These are navigation candidates, not execution evidence.
Before applying the response limit, it prioritizes graph-backed C# consumers
named `<SelectedType>Tests` or `<SelectedType>IntegrationTests` and partial
suites naming the operation. Explicitly selected files can also lead to
tests through a matching namespace import and method call in a named test,
or through an implemented `I<SelectedType>` interface used by a test.
Exact C# type traces can include these test hints within the requested scope.
Directory scopes retain their downstream candidate ordering. Tests in sibling
module projects such as `MealNutritionServiceTests` in the Meals flow remain
recommended. Explicitly scoped and colocated tests remain required.

Changes to `.github/workflows/ci-tests.yml` select `BuildWorkflowGuardrailTests`
and its filtered architecture-test command. The fast graph plan also retains
this test path. An empty full plan explicitly warns that coverage evidence is
missing; it does not imply that verification can be skipped.

For line or branch coverage work with an exact test file, compile reproducible
commands before editing:

```powershell
./.llm-wiki/wiki.ps1 coverage-plan `
  -PlannedPath 'Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/UserAdministrationMutationServiceTests.cs' `
  -Query 'cover the reported uncovered branches'
```

Each supplied .NET test project receives a focused `dotnet test` command, the
repository XPlat coverage command, and a dotCover invocation with an explicit
target working directory. Exact test types in the same project are combined in
its filter. A partial test type includes methods from its other files. The
plan reports requested paths for which no runner was resolved. Multiple
projects use separate coverage outputs. Integration plans also explain the
infrastructure prerequisite.

For an exact standalone PowerShell test or a script that imports Node's built-in test
runner, `coverage-plan` returns the focused command and leaves coverage unset.
An exact `client-live` Playwright spec points to the opt-in owned journey suite.
The launcher runs the whole suite, so the plan shows it as `suiteTest` without a
per-spec command or coverage collector.

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

```powershell
./.llm-wiki/wiki.ps1 test-plan
```

Use `-ProposedPath <path>` before code exists; it may be repeated or supplied as
an array. The planner combines proposed and changed paths and preserves the
effective proposed paths in JSON output. Empty or whitespace-only proposed paths
do not select the repository root for recursive test discovery. The planner preserves the
same focused selection rules. When it resolves an existing Angular spec, its
focused command uses the project's `test:ci:*` script with Angular's supported
`--include` option. An existing backend test-project directory also contributes
its C# tests and exact `.csproj`; that project is emitted as a required focused
command even when it lives under a module-owned `Modules/<Module>/tests` tree.

The plan combines focused existing test files, executable commands, and scenario
prompts for backend, HTTP contracts, authorization, persistence, migrations,
frontend states, localization, security, and observability. Scenario prompts
still require the implementer to choose concrete inputs and assertions from the
changed behavior.

Bug/fix intents include `bug-diagnosis` and `regression-red-green` scenario prompts.
They point to the existing research notes and evidence bundle: diagnose before
editing, observe the expected assertion failure on the unfixed implementation,
then pass the same command and unchanged test files after the fix. These prompts
do not add commands to every plan or force automated tests for display-only work.
Record a concrete manual scenario and the reason when automation is unsuitable;
an unavailable runner is an evidence gap. See the
[canonical protocol](../../docs/ai/AI_WORKFLOW.md#bug-diagnosis-and-regression-evidence).

Repository-wide audit intent selects a representative assessment plan instead
of pretending the current Git diff is the audit scope. It includes architecture,
authentication, webhook signature/freshness and replay, idempotency/concurrency,
outbox/recovery, provider-backed persistence and migration safety, container
supply-chain, MailRelay/MailInbox, and frontend auth/data-flow tests. Explicit
scenarios cover architecture, security/privacy, reliability, contracts/data,
client/CI/operations, webhook authenticity, migrations, deployment, and
dependency inventory. Commands omit `--no-restore` where a cold checkout must be
usable and publish detected .NET, npm, Docker, and provider-test prerequisites.

Focused tests are ranked by evidence: explicitly changed tests first, then tests
inside an explicitly planned test directory, a changed production file's sibling
spec, specs belonging to direct selector
consumers, tests that directly reference changed declared types before common
method names, behavior-
specific tests selected from intent such as idempotency/retry/replay, neighboring
test classes, and finally broad downstream context. Planned paths receive the
same symbol analysis as already changed paths. JSON includes
`focusedTestDetails` with the rank reason. Use `-Compact` to retain actionable
tests, commands, and scenarios while reducing context volume.

Consumer discovery batches large changed-symbol sets into bounded Git grep
patterns. Large refactors therefore keep the same direct-consumer evidence
without exceeding the Windows process command-line limit.
Nearest-project lookup memoizes visited directories within that discovery pass,
including directories with no owning project. Nested projects still take
precedence; every new invocation starts with an empty lookup so project creation
and removal are observed without relying on persisted cache invalidation.
Neighbor-test discovery also reads each directory's first four candidate files
once per invocation. Each direct test still applies its own self-exclusion to
that list, preserving the candidate order and the final union of neighbors.

When a changed or planned Wiki tool uses a known repository antipattern, the
planner searches the whole tool family and returns every match in
`repositoryAntipatterns`. This prevents a fix from stopping after the first
duplicate fixed-depth repository-root traversal.

Each focused test also carries an execution priority: `required` for changed
tests and direct siblings, `recommended` for direct component consumers and
symbol references, and `contextual` for broad downstream evidence.

Focused Angular commands are derived from the actual `package.json` script and
the project's `angular.json` test builder. `--include` is emitted only for the
verified `@angular/build:unit-test` builder; otherwise the planner falls back to
the full project test script and says why in `commandEvidence`.

Commands are grouped by obligation. `required` covers triggered policy and direct
owners, `recommended` covers close consumers, and `full-regression` is the broad
safety net normally delegated to CI. The causal reason is printed
with every command.

When more than three production projects reference a changed contract, the
planner replaces noisy per-project builds with one recommended
`composition-confidence` solution build. Focused Application and Architecture
tests remain required for abstraction-boundary changes.

Record a completed check without creating tracked evidence files:

```powershell
./.llm-wiki/wiki.ps1 verification-record `
  -EvidenceCommand 'dotnet test Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/FoodDiary.Modules.Admin.Application.Tests.csproj --no-restore' `
  -Status passed -DurationSeconds 24 -CoverageScope application-contract
```

Consumer project discovery deduplicates source directories within one request
before finding their nearest project. Native project enumeration retains the
provider's name ordering and hidden/system exclusion; its cache is local to
the discovery pass so later requests observe project additions and removals.
Verbose phases separate test inventory, text matching, Git consumer search and
project discovery. The test and check selection contract is unchanged.
Tests without any changed symbol skip the second declaration-specific search;
declared names are included in the complete changed-name set. Matching tests
still receive the same direct and declaration-specific evidence.

Modern PowerShell batches test-file discovery and text matching in a native .NET
helper. The C# scanner confirms identifier matches with Roslyn, so a path in a
fixture string or a comment alone cannot establish a direct type dependency.
Private method names and common mediator entry points do not establish consumers
in other projects. Check the selected test's assertions before assuming coverage.
The helper retains file order and directory exclusions and rereads source contents
on each request. The planner checks change policy and looks up consumers while
the native scanner searches tests. It waits for that scan even if a lookup fails.
Behavioral matching reuses the captured text only within that request. Windows PowerShell retains the
original scanner. Content-addressed compiled helpers are shared through the
source repository's ignored artifacts, with an exclusive publication lease and
payload checksum; changes, missing artifacts and corruption trigger compilation.

Receipts live under the Git directory and are bound to the command, HEAD, and
the current non-generated worktree fingerprint. A later `test-plan` marks an
exact matching command as `satisfied` and exposes duration and coverage scope;
source changes make the receipt stale automatically. Use `verification-list`
to inspect current and stale receipts.
