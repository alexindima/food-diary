---
id: workflow-task-brief
kind: workflow
status: current
title: Build a task brief
summary: Compile risk, ownership, knowledge pages, tests, policies, and review obligations for the current change.
tags:
  - workflow
  - planning
  - risk
sources:
  - .llm-wiki/tools/Get-LlmWikiToolingContext.ps1
  - .llm-wiki/tools/Get-LlmWikiTaskBrief.ps1
  - .llm-wiki/tools/Ensure-LlmWikiSqliteProjection.ps1
  - .llm-wiki/tools/Get-LlmWikiDiffContext.ps1
  - .llm-wiki/tools/Get-LlmWikiOwnershipImpact.ps1
  - .llm-wiki/tools/Get-LlmWikiTestPlan.ps1
  - .llm-wiki/tools/LlmWikiSourceInventory.ps1
  - .llm-wiki/tools/Test-LlmWikiTestPlanPrecision.ps1
  - .llm-wiki/tools/Test-LlmWikiTaskBriefQueries.ps1
  - .llm-wiki/tools/Test-LlmWikiChangePolicy.ps1
---

# Build a task brief

Wiki-only index maintenance uses the tooling scope without adding product EF
paths from the word `indexes`. Explicit database intent and mixed product/Wiki
paths retain their database planning obligations.

When a change packet supplies its Git diff, the brief uses those paths even
if the objective also matches other tools. An inferred scope can cap risk
during discovery. A resolved diff retains its evidence-based score on refresh.

When scoped impact detects a missing or stale published-source projection, the
brief uses the existing SQLite query recovery to refresh it once and retry.
Facade queries do this inside their private snapshot. A failed recovery remains
an explicit error; it does not fall back to JSON or widen the task's path set.

Intent-inferred paths are low-confidence navigation evidence. For UI work,
confirm the runtime owner with `ui-trace` and supply `-PlannedPath` before risk
classification or editing.

The full brief computes diff and policy once, then passes those compiled objects to
ownership, test-plan, rollout, and ADR analysis. Its JSON also includes the
resolved rollout plan and decision context for downstream planning tools.
It also queries the scoped compiled impact once and passes its frontend
contracts to the test planner. Direct test-plan calls retain their own SQLite
query. These inputs are reused only within the current request.

MCP requests compact JSON and prepares its test plan separately. For a scoped
brief, the diff reader selects module ownership and impact from the same SQLite
transaction. It checks the three compiled indexes and seven impact sources.
If any projection is stale, the reader refreshes once and retries both selections.
An existing diff or an intent search that already supplied the catalog keeps
its separate impact lookup.

The compact response keeps module ownership, Wiki pages, warnings and policy
checks. It skips test discovery, rollout and ADR analysis. The standalone test planner still finds
focused tests and affected test projects without scanning Wiki page headers.
Use the full brief for rollout and decision details, or the standalone diff
for changed symbols and applicable agent guides.

Test discovery prunes build and dependency directories before descending into
them, retains the planner's hidden/system-file rules, and does not follow
directory links. Matching source text is captured once per request and reused
for symbol and behavioral test selection. Word matching, test priorities and
required checks are preserved; this does not reuse freshness across requests.

Use `-Verbose` to inspect `Task brief phase=` and `Test plan phase=` durations.
They distinguish cache lookup, scope/diff analysis, planners, compiled impact,
test discovery and serialization without adding fields to the JSON response.
For a combined read, the scope/diff phase includes the SQLite round trip.
The impact diagnostics report that shared round trip and the time spent
selecting impact records within it.

Use one command to prepare or review a change:

```powershell
./.llm-wiki/wiki.ps1 brief
```

Before implementation creates a diff, pass the expected files explicitly:

```powershell
./.llm-wiki/wiki.ps1 brief `
  -Intent "Add provider controls to account settings" `
  -PlannedPath @(
    'FoodDiary.Web.Client/src/app/features/profile/pages/account.ts'
    'FoodDiary.Web.Client/src/app/features/profile/pages/account.html'
  )
```

`Intent`/`PlannedPath` are aliases for the standard objective/proposed-path
inputs. Proposed and explicitly changed paths are combined for classification,
while `change.intent` and `change.proposedPaths` preserve planning provenance.

For a committed change, use `brief -BaseRef <before> -HeadRef <revision>`.
An explicit revision range supplies the changed paths before intent ranking.
Pass `-ChangedPath` when the review needs a narrower file set.

If only `-Intent` is supplied, the brief ranks matching C# and frontend symbols
and returns up to eight inferred paths. This mode is explicitly marked
`intent-inferred` with low confidence and provenance; confirm it with
`-PlannedPath` before treating the result as authoritative. An unscoped brief
returns a structured `nextSteps` entry with copyable commands instead of only
an empty risk packet. For simpler shell input, multiple paths may be supplied
as one semicolon-delimited value: `-PlannedPath 'path/one;path/two'`.
The unscoped response is produced before policy, ownership, test-plan, rollout,
decision, or compiled-index analysis. With no task evidence to rank, avoiding
those repository-wide dependencies keeps the result fast and deterministic
across shells and CI environments.

A broad repository audit is a separate mode, not an unscoped feature request.
When intent names a repository-wide assessment across multiple risk dimensions,
the brief returns `analysis.mode=broad-assessment`, eight assessment lanes, the
33 application modules as assessment coverage, a representative cross-layer test
sample, and a high review-exposure score. That score expresses required audit
breadth rather than a confirmed defect or changed-code severity. Its next step
links topology, privacy, security, architecture health, quality, dependencies,
journeys, and the repository-assessment test plan.

SQLite is the only compiled-index query provider. Generated JSON snapshots remain
inputs for the sole Node projection writer and reviewable Git artifacts. Queries
validate exact source hashes, select bounded records in SQL, and report explicit
recovery errors when preparation fails. Backend-only preparation works without
TypeScript; frontend code-graph discovery requires the locked npm dependencies.
Direct behavior tests cover identity, selection, scope, freshness and output bounds.

The brief combines changed scopes, directly affected and downstream modules,
scoped instructions, relevant wiki pages, focused tests, test scenarios,
structural hotspots, direct test-reference gaps, review obligations, structural
violations, and a deterministic risk indicator. `focusedChecks` lists commands
backed by the test planner. `requiredChecks` lists policy obligations. Planner
warnings describe missing evidence, and `focusedChecksTruncated` marks a compact
list that omitted commands.
The score prioritizes review depth; it is not a substitute for engineering
judgment or a security severity rating.

Frontend risk also accounts for modal/dialog flows, responsive breakpoints,
accessibility contracts, and multi-state interactions. These signals are
derived from the intent, path names, and existing scoped source, and keep
interactive UI changes from defaulting to low risk merely because no API or
database boundary changed.

Intent inference uses explicit frontend and backend vocabulary before ranking
symbols. Visual terms such as SVG, SCSS, styling, layout, and component keep
the candidate set in frontend sources unless the intent also names a backend
concern. Only candidates within one point of the best score are retained.

Presentation-only changes contain templates, styles, SVG, and tests but no
production TypeScript. Existing state-related words in those files do not by
themselves imply changed interaction behavior. Their risk profile and uncertain
intent-inferred work are capped at medium unless API, database, deployment,
configuration, security, or privacy evidence independently requires more.
The risk packet exposes `rawScore`, `profile`, and `calibration` so callers can
see when such a cap was applied.

For agent context, prefer `brief -Compact -Format Json`. It retains risk,
paths, instructions, focused tests, scenarios, checks, and review obligations,
but replaces large consumer and contract objects with impact counts.
