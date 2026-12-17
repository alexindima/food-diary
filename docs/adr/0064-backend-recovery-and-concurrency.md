# 0064. Recovery, concurrent editors and bounded backend work

Status: Proposed

Date: 2026-12-17

## Context

The regression cases for [0063](0063-backend-consistency-and-recovery.md)
passed while adjacent paths still mixed versions, overwrote edits or lost
financial work. The following decisions extend those guarantees across owners.

## Decisions and executable checks

1. Pair each Stars refund with the payment by charge and validate its owner.
   A missing payment leaves an unresolved observation. Only a confirmed first
   charge authorizes scheduled cancellation. Verify event permutations, duplicates,
   later paid periods and races with cancellation in Billing application tests.
2. Reserve the billing lifecycle in the account cleanup transaction before
   locking Users. Skip accounts with unresolved refunds. A versioned receipt
   distinguishes exact replay after purge from a changed event. See the
   [Stars runbook](../backend/TELEGRAM_STARS.md) and SharedBillingContextIntegrationTests.
3. Require the observed aggregate revision on a catalog update. Cover publication,
   days and meals, including a clear. Reject missing or stale revisions and refuse
   to silently discard inaccessible recipes. FD0032 and WriteBoundaryTests check
   the command shape. Verify two stale editor submissions against persistent data.
4. Read the recipe and publication state within the same bounded snapshot.
   Compare the complete result and revision against committed versions while a
   second context edits the recipe. MealSnapshotConcurrencyTests exercises this.
5. A current publication pins each asset through a restrictive foreign key.
   Superseding or completing a revision releases the active key and preserves
   historical IDs. Test concurrent deletion, release and migration of existing rows.
6. Project favorite meal totals and item count in one statement. Verify that a
   competing edit never produces a mixture of two committed meals.
7. Persist removed product references inside the mutation transaction before
   querying usage. The shared unit of work flushes the links. The same transaction
   owns removal and deletion messages. Verify the last detach and a shared image.
8. Bound distinct nodes, depth, loaded rows and intermediate ingredient work.
   Combine quantities for shared descendants with serving factors. Preserve text
   semantics and access rules. Test diamonds, cycles and limits without returning
   a partial shopping list. See MealPlanRecipePrivacyIntegrationTests.
9. Build one bounded recipient queue per Web Push batch, then recheck each
   candidate before claiming it. Rotate recipients and retain persisted service
   order between batches. A paused transport leaves rows pending. FD0033 checks
   direct grouping over an unfiltered outbox. Verify SQL counts, competing claims
   and fairness in SharedDeliveryContextsIntegrationTests.

## Rollout

Run the [migration preflight](../backend/BACKEND_MIGRATION_SAFETY.md) before
upgrading. Old writers cannot maintain the active reference key. Stop them for
the migration and deploy matching API and workers. Refresh the admin client
with the API so its catalog editor sends the observed revision. Missing revisions
fail with 400 and stale edits with 409. A paused Web Push transport may accumulate
a backlog. Check pending volume before resuming.
