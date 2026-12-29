# ADR 0070. Personal nutrition assistant and memory

- Status: Proposed
- Date: 2026-12-29
- Owners: NutritionAssistant (proposed), Users, Ai, AiPromptTemplates, WeeklyCheckIn, Export
- Related: [0059](0059-purpose-specific-privacy-controls.md), [0069](0069-weekly-ai-nutrition-analysis.md), [0071](0071-assistant-budgets-and-proactive-delivery.md)
- Supersedes: None

## Context

WeeklyCheckIn produces a report for a closed period. A user may want to explain a
constraint, correct an observation and try an alternative over several weeks.
A report snapshot cannot capture that evolving relationship. Replaying a full
transcript could disclose unrelated information or revive a forgotten preference.

## Decision Drivers

- Support free text from the first release, including for users with an empty diary.
- Let people inspect, correct, limit and erase what influences an answer.
- Preserve domain ownership, numerical accuracy and continuity across provider changes.

## Considered Options

1. Extend weekly reports with conversation state. This couples ongoing chat to report eligibility and archival rules.
2. Keep the conversation with a provider. This complicates selective withdrawal and source removal.
3. Give Food Diary ownership of the conversation and build a fresh, limited context for each turn.

## Decision

### One conversation and explicit ownership

Choose option 3. Introduce NutritionAssistant in the modular monolith. Store one persistent,
searchable conversation per account in Food Diary PostgreSQL. A report, recipe, plan or meal
can open that conversation with an owner-checked reference. Keep dietitian messages private
to their existing channel. A future temporary conversation must isolate its context,
skip durable chat history and memory, and disclose any external processing.

NutritionAssistant owns turns, summaries, memory, proposals, experiments, feedback and
commitments. WeeklyCheckIn owns reports and checks the period against the grant recorded by Users.
Ai owns provider execution, response validation and cost accounting. AiPromptTemplates
versions instructions. Keep the dependency graph acyclic through narrow owner contracts.
[ADR 0071](0071-assistant-budgets-and-proactive-delivery.md) covers budgets and delivery.

### Consent and context

Users records versioned purpose grants and withdrawals. Require separate authorization
for assistant processing. Existing recognition and weekly grants cannot enable chat.
Explain that typed text goes to the provider, including personal details a user enters.
Offer chat without diary access. Let owners preview additional data, decline it or grant
access for a single turn or future use. Bind single-turn access to that turn and scope.
Separate permission to read, retain, send externally and initiate contact. Keep weight,
waist, their targets and derived trends inside Food Diary by default. Scope any new
grant to the requested categories, granularity and period.

Build each request from permitted recent messages, relevant memories and bounded,
consistent projections of current owner data. Apply the same restrictions to summaries,
tool results and conversation excerpts. Exclude identifiers, photos, notes and unrelated
records by default. Bound queries, rows, tool calls, input and output. Use `store: false`
and disclose provider retention separately. Keep private content out of logs and job arguments.

Recheck owner access, entitlement, original consent, scope and revision before each
external transfer, including token counting, tool continuations and retries. Call providers
outside locks and retried transactions. On withdrawal, stop pending transfers. Recheck
under the owner lock before publishing or storing a result. Discard stale output, cancel
dependent work and settle incurred costs. Previously transmitted data cannot be recalled.

### Evidence, safety and actions

Food Diary computes nutrition and goal comparisons using dated targets, known portions
and metric-specific coverage. Bind claims to validated evidence references. Preserve
unknowns, distinguish missing entries from skipped meals and ask about uncertain patterns.
Allow free-form explanations and alternatives. Treat food labels and tool results as data.
Identify the assistant as fallible AI. Avoid diagnosis, treatment, unsupported deficiency
claims and causal claims about weight. Refer clinical questions to a qualified professional.

Respect stated restrictions immediately. Check known allergens against ingredients locally.
Withhold a proposed food if its compatibility with a declared allergy cannot be established.
Show the exact action and obtain confirmation before changing user data. Send meal changes to
Meals, private recipe creation to Recipes and personal plans and shopping lists to
MealPlanning. Owners recheck access, original revision, ingredient visibility and replay
identity. The assistant can propose a dish without creating a recipe. Saved plan entries
reference accessible recipes. Confirm new recipes, the plan and purchases independently.
Return committed results after partial failure and resume only pending steps. Keep catalog
publication outside chat. Plans, purchases and proposals cannot establish consumption.

### Memory lifecycle and erasure

Keep chat history, permission to use memory and automatic saving independently controllable.
Record source, scope, revision, confirmation and expiry. Allow reversible automatic saves
only for explicit everyday preferences under opt-in. Require specific confirmation for
sensitive details. Never infer a lasting preference from an isolated event or remove
an allergy automatically. Expire temporary circumstances. Recompute observations from
current evidence. Keep model hypotheses separate from facts and user-reported outcomes.

Support inspection, correction and forgetting in chat and settings. Turning memory off
stops reads and writes. Forgetting removes the selected item and invalidates derived
summaries, indexes, caches, pending proposals and reminders. Exclude affected source
spans from future context and extraction even if the owner retains the original transcript.
When precise exclusion is uncertain, omit the whole affected source. Track exclusions
without keeping the forgotten value. Fence stale workers against deletion and regrant.

Export projects owner-visible assistant data through its bounded personal archive.
Distinguish clearing memory, deleting history and erasing all assistant data. Remove
dependent content and queued work on erasure. Preserve independent diary entries,
recipes, plans and shopping lists. Join the Users account purge transaction for full
account deletion.

## Pilot implementation in the worktree

The target ownership above remains proposed. The pilot uses a separate conversation
and request handlers within WeeklyCheckIn to reuse the authenticated report reader
and meal projections. The assistant has an independent opt-in and can work without
a report. Users owns the current account, entitlement, calendar and base grants.
The conversation stores the accepted assistant notice version, time and exact base
grant times. A changed base grant requires fresh opt-in. The pilot has no searchable
archive or provider thread.

The content column is a bounded owner-only snapshot. Keeping the transcript,
suggestions, confirmed preferences and current experiment at one revision allows
an owner edit to invalidate pending publication and all reusable context in the
same transaction. Keep at most 100 messages, six recent messages for context,
20 explicit memories and one current experiment. One-use questions and answers
remain visible but never become future prompt context. A browser download uses
the authorized projection. A content wipe leaves only the allowance checkpoint
and text-free operation receipts. Deleting the user cascades through both tables.

The pilot sends no measurement series, photos, user IDs or profile fields to the
provider. Free text can contain personal information supplied by the user.
The optional attachment contains only the report start and two coverage counts.
The v2 diary notice requires confirmation before using the expanded projection.
Require the client to specify the version it displayed when granting access.
A stale tab may still revoke permission.
Only the selected local period (today, seven or twenty-eight days) is eligible,
including a one-turn override. Send all recorded meals through the current instant,
grouped by date with meal type, food names, amounts, units and known meal totals
for calories, protein, fat, carbohydrates and fibre. Preserve unknown values.
Use a request-local food dictionary and retain the most frequent foods as an
index. Never silently substitute a sample when the context exceeds the budget.
The independent goals grant covers calorie targets. Confirming an idea opens an existing editor
or a review step. It does not mark a planned meal as eaten.

## Consequences

### Positive

- Users can explain why a suggestion failed and decide which details carry forward.
- Food Diary can change providers while retaining owner-controlled history.

### Negative

- Source tracking, revocation and deletion require coordination across requests and workers.
- Limiting context can require a follow-up question about missing information.

## Enforcement

- Register the owner in the [backend manifest](../architecture/backend-modules.json) and [dependency graph](../architecture/module-dependencies.json).
  Extend [manifest tests](../../Tooling/tests/FoodDiary.ArchitectureTests/BackendModuleManifestTests.cs) and [project checks](../../Tooling/tests/FoodDiary.ArchitectureTests/ProjectDependencyMatrixTests.cs) during implementation.
- Extend [consent tests](../../Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/PrivacyConsentHandlerTests.cs) and [archive tests](../../Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/PersonalDataExportTests.cs).
  Test cross-account isolation, revocation during counting and generation, and forgetting with retained history after restart.
- Verify evidence, allergy conflicts, replayed actions, concurrent edits and purge in integration tests with synthetic data and a provider stub.

## Follow-up

- Review retention, notices, provider handling and deletion evidence before rollout under the [implementation plan](../plans/personal-nutrition-assistant-plan.md).
