# ADR 0069. Weekly AI nutrition analysis and the trial report

- Status: Proposed
- Date: 2026-12-27
- Owners: WeeklyCheckIn, Users, Billing, Meals, Ai, Notifications
- Related: [0049](0049-owner-nutrition-reads-and-dashboard-composition.md), [0059](0059-purpose-specific-privacy-controls.md), [0066](0066-ownership-and-replay.md), [0067](0067-durable-ownership-and-message-lifecycle.md)
- Supersedes: None

## Context

FoodDiary already compares local calendar weeks. A logged day can contain a
single meal. A reader of the aggregate alone cannot tell whether a low total
reflects an incomplete diary. Daily targets can change during the period.

The seven-day Premium trial starts at an instant. A Saturday start leaves only
two calendar dates before Monday. A Monday start can expire before the worker
runs. Checking current Premium access at dispatch would make access to a report
depend on queue timing. Scheduled analysis also sends a wider set of data to
a provider than a user-initiated food recognition request.

## Decision drivers

- Give users a predictable report for the period they earned, including one
  trial report, without extending general AI access.
- Keep normal weekly statistics usable during provider failures.
- Keep consent revocable, inputs bounded and numerical claims verifiable.
- Recover from restarts and delayed delivery while protecting interactive AI work.

## Considered options

1. Generate on first view. This saves calls for unread reports but makes a
   morning readiness notification impossible before the first visit.
2. Run one Monday batch for everyone with active Premium at execution time.
   This misses trial users and makes retries sensitive to expiry.
3. Persist a period-specific entitlement and process it asynchronously. This
   adds durable state and reconciliation but supports scheduled delivery,
   delayed work and a separate trial period. Choose this option.

## Decision

### Ownership and access

WeeklyCheckIn owns the report, its period, durable work and read history.
Users and Billing supply authoritative coverage facts through their contracts.
Meals owns consumption and Users owns dated goals. Ai owns provider calls,
budget reservations, usage and response validation. Notifications owns the
feed and push delivery. Job Manager schedules application operations.

A weekly entitlement covers the local Monday-to-Monday interval just closed
when regular Premium covered its last instant. Store the zone and both UTC
bounds. Use half-open intervals. A trial alone earns one report for the exact
interval from trial start to expiry. Do not align it to Mondays. Resolve any
overlap with a paid report before dispatch and retain the winning identity
across retries. Capture coverage durably so a missed scheduler run can be
recovered from historical facts. Track admission per pilot member and separately
for public rollout. Never backfill a period that ended before or at admission.
A trial takes precedence when it covers at least four full local days of a paid week.

A worker may consume only that specific entitlement with the corresponding
budget. An expired trial cannot authorize unrelated requests. A subscription
lapse does not revoke access to a stored report. Only its authorized owner
can read it. Account closure, erasure and privacy restrictions still apply.

### Consent and evidence

Require a versioned opt-in for automatic diary analysis alongside applicable
health and AI choices. Recheck the account, consent, entitlement and budget
before every external attempt, including token counting. Withdrawal stops
pending transfers. Suppress publication if authorization is withdrawn during
a call. Push permission is independent.

Keep the saved report and display facts until the owner deletes the report or
the account is erased. Expiry and withdrawal of the weekly opt-in preserve history
subject to health-data access rules. Allow an owner to download the display data.
Erasing a report clears its content, input fingerprint and pending delivery.
Retain a cancelled period key for deduplication until account erasure. Existing
generic notices cannot open or regenerate erased content.

Build a bounded, consistent snapshot of effective meal items, local times,
recorded totals and the goals applicable on each date. Exclude photos, notes,
account identifiers and unrelated health data. Compute comparisons in FoodDiary.
Preserve unknown values and partial days. The model selects evidence-backed
observations and suggests a small optional action. It cannot prescribe care,
modify goals or write to the diary. Validate structured output and evidence
references before publishing. In `weekly-v2` the provider selects only fact IDs,
approved action codes and an optional number of practice days. The server renders
the selected evidence in the user's language at first preparation and freezes
that locale on retry. An edited input terminates the retry. Keep deterministic weekly statistics available
independently.

### Recovery and delivery

Use durable, unique period identities, leased attempts and conditional completion.
Call the provider outside transaction locks and retried database callbacks.
Commit a validated report and durable notification intent together. Reconcile
ambiguous provider outcomes before reissuing work. Local uniqueness guarantees
one published result, not exactly-once execution by an external provider.

Schedule delivery against local time and actual completion. Recheck the owner,
report and channel preferences on dispatch and retries. Use a generic message
and an authenticated link to the exact report. Track provider attempts, final
reports and transport outcomes separately. Keep diary data out of telemetry.

## Consequences

### Positive

- A late worker can finish an earned report after access expires.
- Reopening history costs no provider calls. A failed push leaves the report intact.
- Interactive recognition can take priority when the provider limits traffic.

### Negative

- Background processing may produce unread reports. Consent, storage,
  erasure, usage reconciliation and late work need explicit handling.
- Historical reports describe the recorded snapshot. Later edits can make
  them stale. A trial can span two partial local days.

## Enforcement

- Exercise expiry boundaries, time zone transitions, consent withdrawal,
  subscription conversion and account erasure with a controlled clock.
- Verify uniqueness, concurrent claims, rollback, crash recovery and durable
  notification creation against PostgreSQL. Resolve jobs in production DI scopes.
- Test incomplete diaries, unsupported claims, malformed output, redacted logs,
  provider throttling, push retries and owner-only links.

## Follow-up

Deliver through the [phased implementation plan](../plans/weekly-nutrition-ai-analysis-plan.md).
Review the purpose notice, overlap policy and operational thresholds
before rollout. Replace this planning link with the maintained guidance when
the plan is retired.
