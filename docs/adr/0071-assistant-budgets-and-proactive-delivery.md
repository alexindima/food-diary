# ADR 0071. Assistant budgets and proactive delivery

- Status: Proposed
- Date: 2026-12-29
- Owners: NutritionAssistant, Ai, WeeklyCheckIn, Notifications, Users, Billing
- Related: [0066](0066-ownership-and-replay.md), [0067](0067-durable-ownership-and-message-lifecycle.md), [0069](0069-weekly-ai-nutrition-analysis.md), [0070](0070-personal-nutrition-assistant-and-memory.md)
- Supersedes: None

## Context

A question can trigger several paid calls, even if the answer fails. Costs vary
by model, cache use and audio. Recognition, imports and reports share capacity.
Follow-ups can duplicate report notices or lose their purpose before delivery.

## Decision Drivers

- Give users a predictable allowance and protect recognition and earned reports.
- Bound total spend across operations, concurrent callers and restarts.
- Respect current consent, access and contact preferences on every attempt.

## Considered Options

1. Share a token pool across features. Heavy chat use can exhaust recognition.
2. Limit messages alone. Tool calls and variable provider rates leave spend open.
3. Combine allowances, a shared monetary ledger and coordinated delivery. Choose this option.

## Decision

### Ownership and periods

NutritionAssistant owns accepted turns, their answers and the purpose and
eligibility of each initiative. Ai owns provider dispatch, usage, quotas and
the monetary ledger for all paid AI operations. WeeklyCheckIn retains report
entitlements, generation jobs and history under [0069](0069-weekly-ai-nutrition-analysis.md).
Notifications owns the feed, device eligibility, transport and delivery receipts.
Each module exposes narrow operations for changes to its own state.

Version allowances, protected allocations, rates and scheduling rules with
effective dates. Keep separate counters for user turns, onboarding, trials,
reports and proactive work. Opening history or confirming an existing action
uses no turn. Protect recognition and earned reports from discretionary spend.

Use half-open user-local weeks bounded by Monday midnights. Resolve each
boundary separately and persist the zone and UTC instants. A zone or policy
change cannot reopen an allowance. Budget each provider dispatch against its
UTC calendar month. Account for intersecting partial weeks, permitted carryover
and trial conversion when sizing allocations. Before crossing a month boundary,
move only undispatched cost reservations into the new month under its limits.
Settle dispatched work in its original period even when confirmation arrives late.

### Admission, execution and recovery

Persist the operation ID, owner, purpose, versioned request fingerprint and turn state
before scheduling. Reject conflicting reuse. Replay only authorized status or saved results.
Keep the ID reserved through job cleanup and content erasure while the account exists.
Replays cannot restore erased content or initiate new provider work.

Hold a turn slot atomically with admission. Serialize competing admissions and
settlements in a common lock order across owner lifecycle, operation identity,
periods in chronological order and individual reservations. Use durable receipts
between owners. Recover interrupted transitions before dispatch. Keep external
calls outside locks and retried transaction callbacks.

Before each attempt Ai reserves maximum cost and token usage, enforcing
the account ceiling and protected allocations atomically. Pin rates, round
reservations up and block unpriced routes. Bound cumulative input, output,
tool results, calls, retries, latency and cost across the turn and all fallback models.

Bind each dispatch to an attempt identity. Fence expired workers on renewal,
failure and completion. Recheck the owner, entitlement, purpose, consent version
and permitted data before each transfer, including token counting, and before
publication. A revoked grant suppresses output and pending delivery. Record
provider cost independently of whether the user receives an answer.

Commit the validated answer and consumption of its turn slot together. Release
the slot on terminal failure. Reconcile confirmed usage once against the original
reservation and release unused capacity. Keep ambiguous charges covered and
block redispatch until resolved. Reconcile late evidence against that same entry.
Recover abandoned holds with proof of non-dispatch or a conservative debit.
Record overages and block further affected work pending reconciliation.

### Proactive delivery

Require a separate opt-in for initiatives and respect each channel permission.
Coordinate report notices, follow-ups and reminders by owner, purpose and source
event. Reserve a single contact opportunity across channels before scheduling.
Coalesce overlapping topics, preserve report access and apply local quiet hours,
frequency limits and expiry. Persist the winning intent with its source decision.

Before each delivery attempt recheck the current source, recipient, consent,
schedule version, local time, channel and read or dismissal state. Stop stale
work. Deduplicate retries per intent and destination. Transport retries reuse
the saved result. Keep push text generic and authenticate access to the target.
Clear sensitive queue payloads on terminal transitions. Exclude conversation
content, diary entries and health data from telemetry, URLs and lock keys.

## Pilot implementation in the worktree

Only the conversation budget is implemented here. The shared ledger, automatic
reconciliation, cross-feature spend ceiling and proactive notification delivery
remain proposals. Keep the pilot disabled until those limits and provider costs
have been evaluated. Do not present USD 3.50 as an enforced all-feature cap.

WeeklyCheckIn serializes admission per owner, outside the model call. Each
receipt records a charge and outcome belonging to the entire user and operation
key. The same key cannot start new paid work after transcript deletion. An allowance
checkpoint on the owner row keeps the local day, week, burst and UTC spending
windows together and survives erasure of the private conversation. The owner
can revoke consent without waiting for the provider. A reply from an invalidated
reservation cannot be published. Unknown charges keep their full reserve.
The current implementation can keep the full reserve after a concurrent edit
even if the eventual receipt records a lower cost. The cap is conservative.

The assistant only offers a local, in-chat question. It creates no background
generations, inbox items or device notifications. The eligible windows are
Monday and, for gentle mode only, the Thursday after the experiment falls due.
Only show a card during local daytime after 72 hours without a conversation.
Dismissal suppresses it for seven days. Rendering a card consumes no turn.

## Consequences

### Positive

- Retries preserve the user's allowance and account for provider spend.
- Contact decisions survive worker failure and changes in user preferences.

### Negative

- Pending reconciliation can temporarily reduce available capacity.
- Versioned pricing, reservations and contact coordination add operational work.

## Enforcement

- Extend [quota tests](../../Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/AiQuotaRepositoryIntegrationTests.cs) for competing features, boundary changes, duplicate IDs, lost acknowledgements and late settlements.
- Extend [report tests](../../Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/WeeklyAnalysisIntegrationTests.cs) and [delivery tests](../../Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationWriterDeliveryEligibilityTests.cs) for competing notices, withdrawal, clock changes, stale workers and erased targets.
- Review new ports and transactions in the [runtime boundary manifest](../architecture/runtime-module-boundaries.json) and [persistence inventory](../architecture/persistence-capabilities.json).

## Follow-up

- Validate policies and recovery scenarios in the [implementation plan](../plans/personal-nutrition-assistant-plan.md) before rollout.
