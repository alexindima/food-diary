# 0065. Pending payments, consistent reads and delivery retries

Status: Proposed

Date: 2026-12-17

## Context

A local timeout can expire while a provider operation is still in progress.
Queues can replay old states after more recent changes. Independent reads and
effects can also disagree inside a single user action. Extend [0064](0064-backend-recovery-and-concurrency.md)
at the following ownership boundaries.

## Decisions

1. Keep an approved Stars invoice reserved across checkout retries. Verify the
   original charge and period independently of the approval deadline. Only
   the paid event grants access. Follow the [recovery procedure](../backend/TELEGRAM_STARS.md#uncertain-pre-checkout-outcomes)
   when delivery is interrupted.
2. For Stripe, compare provider, customer, agreement, event identity and time.
   A terminal cancellation stays terminal. Refresh an ambiguous queued
   nonterminal snapshot outside the retryable transaction. Recheck the version
   after locking and use existing inbox backoff on failure or a competing update.
   Keep invoice-only history separate.
3. Prevent checkout from displacing a dispatched YooKassa renewal or a payment
   awaiting status. Preserve the schedule and original reference for the next
   GET. A final decline permits checkout. If the task is disabled or POST
   retries are exhausted, reconcile the original attempt with the provider.
   Preserve the key until a verified outcome is available. Never replay a
   charge outside its idempotency window.
4. Authorize the shopping overview first. Read the page and detail in a
   bounded snapshot and resolve equal creation dates consistently by identity.
5. Before publishing, price the graph in repeated ingredient uses, grouped
   items and allowed quantities. Recheck when generating the list since a
   recipe can change. Keep drafts editable. Avoid copying full ingredient
   arrays per meal for editor responses.
6. Recheck time-sensitive notification references with the owner on each push
   attempt. Finish stale work without a transport call. Preserve feed history
   and distinguish explicitly requested test messages.
7. Flush recipe and step image removals in the owning transaction before
   checking usage or enqueueing deletion. Keep shared images and roll back
   staged changes together if a write fails.
8. Insert a MailRelay delivery event and apply its suppression in one transaction.
   A duplicate provider identity cannot undo a later manual unblock. Historical
   partial writes require reconciliation with the operator history.
9. Reclaim expired broker work. Verify the claim generation and lease when
   renewing or completing an attempt. A process can still stop after publishing
   but before acknowledgement. Keep the email consumer idempotent.

## Enforcement and trade-offs

FD0034 and FD0035 check checkout ownership and direct gateway calls in billing
transaction callbacks. The architecture suite checks the write boundaries,
snapshot dependencies, publication order and delivery checks. Integration
tests exercise concurrent commits, retries, role persistence, rollbacks and
lease loss. The static checks cannot prove payment or delivery outcomes.

Ambiguous payments can delay a new purchase until reconciliation. Existing
orphan payments and interrupted delivery events require independent review
before any backfill. Do not automatically replay financial history, re-enable
a provider or reapply old suppressions during deployment.
