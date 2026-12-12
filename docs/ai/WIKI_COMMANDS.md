# Choosing Wiki commands

For a cross-module task, start with the Development MCP tool `get_development_context`. Supply an exact handler or contract and set `navigationOnly` to `true`. Follow the reported declaration, consumers, tests and gaps. Confirm the actual calls before extending the scope.

From PowerShell at the repository root, these commands inspect the same kind of change. The contract belongs to RecentItems. Look for the calls in Meals and distinguish them from registration and tests.

```powershell
./.llm-wiki/wiki.ps1 ownership -ChangedPath Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs
./.llm-wiki/wiki.ps1 contract-consumers -Query IRecentItemUsageRecorder -Format Json
./.llm-wiki/wiki.ps1 journeys -Query 'Недавние продукты после изменения приёма пищи' -Format Json
./.llm-wiki/wiki.ps1 integration-scan -Intent 'Check usage recording after a meal change' -PlannedPath Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs -Format Json
./.llm-wiki/wiki.ps1 test-plan -Intent 'Check usage recording after a meal change' -PlannedPath Modules/RecentItems/Contracts/Common/IRecentItemUsageRecorder.cs
```

Pass the confirmed paths to `develop -Intent` to start a bounded change. This captures a baseline. For larger changes use `start` with an explicit workspace. See [AI workflow](AI_WORKFLOW.md) for verification and handoff.

## Inspect a command safely

```powershell
./.llm-wiki/wiki.ps1 develop -Help
./.llm-wiki/wiki.ps1 help -Tier governed
./.llm-wiki/wiki.ps1 help -Tier experimental
./.llm-wiki/wiki.ps1 task-cache-reuse -Help -Format Json
$catalog = ./.llm-wiki/wiki.ps1 help -Detailed -Format Json | ConvertFrom-Json
$catalog.groups
$catalog.commands | Where-Object group -eq frozen | Select-Object command, purpose, tools
```

`-Help` skips dispatch. `usageKind=syntax` gives command-specific syntax. For shared actions, `usageKind=route-inputs` lists parameters referenced by the PowerShell route. The selected action may require only a subset. Check `routeLine` in [wiki.ps1](../../.llm-wiki/wiki.ps1) and the listed tool under `.llm-wiki/tools/` before using an unfamiliar action.

## Experimental command lifecycle

The [registry](../../.llm-wiki/policies/command-registry.json) groups experimental commands by their actual implementation. Run the catalog query above for current counts.

| Group | When to use it |
| --- | --- |
| `diagnostics` | Explain ranking with `context-explain`. Run dedicated measurements when investigating retrieval. |
| `workflow` | Existing tasks call these implementations for context, evidence, checks and outcomes. Prefer the guided workflow for daily development. |
| `administration` | Manage scheduling, agent leases, assignments and orchestration. These commands can change shared state. |
| `frozen` | Maintain compatibility with existing experiments and workspaces. Preserve read, verification and rollback paths. Avoid new dependencies or extensions until a task demonstrates a measurable benefit. |

The control-plane change `00b0bfd97` introduced orchestration and workflow experiments together. Retrieval diagnostics came later in `40cf68f58`. A shared stability tier does not imply shared usage. The December 2026 review found no events in the tracked instruction experiments, context strategy outcomes, learning experiments, learning health, memories or repair learning registries. Several managers still have direct callers, including workspace completion. This supports freezing expansion while retaining the interfaces.

Review `task-cache-*` and `task-dispatch-snapshot-*` first for eventual retirement. In the reviewed tree their managers had references in the dispatcher and tests only. For fresh evidence use `evidence-run`. For current dispatch statistics use `task-dispatch-metrics`. These alternatives do not import previous evidence or reproduce historical comparisons.

## Measure demand locally

Recording is off by default. Add `-CountUsageAs operator` or `-CountUsageAs automation` to an intentional experimental invocation to count one dispatch attempt. This flag applies to that invocation alone. Help, other tiers, CI, smoke runs and read-only snapshots are excluded. Direct tool calls bypass the dispatcher.

Local monthly totals live in `.artifacts/llm-wiki/command-usage/YYYY-MM.json` and contain only source categories, registered names and counts. Collection is best effort. A failed action can count, and a busy or unavailable file can miss an attempt. No command arguments, paths, identities or per-event timestamps are recorded.

Before removing an interface, inspect direct callers, automation and existing workspace data. Compare observations over a complete work cycle, exercise the replacement and provide a migration path. Missing opt-in records alone cannot establish disuse.
