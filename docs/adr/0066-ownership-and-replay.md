# 0066. Ownership and replay across asynchronous operations

Status: Proposed

Date: 2026-12-18

## Context

A checkout, job or reminder can outlive the state that authorized it. A second
request may see only part of the first operation. These decisions extend
[0065](0065-settlement-and-delivery.md) to the transitions where that matters.

## Decisions

1. Serialize webhook admission, checkout replacement, settlement and purge by
   billing owner. An accepted Stripe or Paddle activation for the current customer
   reserves the checkout through processing, including retries after failure.
   Look for it before provider HTTP and again under the owner lock. Invoice-only
   observations and other customers must remain independent. If the first
   notification of a new agreement arrives after a different plan was reserved,
   retain a conflicting activation without a payment amount for reconciliation
   when a local checkout for that customer and plan supports it.
   Discard stale snapshots and previously settled agreements before this check.
2. Before starting a renewal, read the current profile under the owner lock.
   Skip an inaccessible account without creating an attempt. If a payment ID
   already exists, poll it to a terminal outcome even after account deletion.
   Keep the ledger and purge guard in sync and withhold access from closed accounts.
   An ambiguous dispatch still requires reconciliation.
3. Clear a managed image and its URL together. Check covers, gallery entries and
   steps for references to the same object. Copies across owners must drop these
   references. Retain unrelated external URLs.
4. Use one bounded read snapshot for a recipe page, its children, usage, recent
   items and revision. Materialize the data before generating an export file.
5. Keep meal plan counts, page rows and derived page totals on the same version.
   Test both page types with a concurrent writer between statements.
6. Serialize food recognition job admission and meal receipt creation on the
   same operation ID. Preserve replay of an existing job. A durable receipt
   reserves the ID across job deletion and across users.
7. Lock and recheck the accepted dietologist relationship with the open task
   before recording a reminder. A later invitation cannot revive older tasks.
8. Bind a weekly push to its scheduled local date and schedule version.
   Recheck both against the owner on every attempt, before counting or sending.
   Complete stale work without delivery. Keep explicit test notifications separate.
9. Treat missing, empty and whitespace-only optional MailRelay keys alike.
   Distinct requests without a key create independent messages.
10. Resolve a keyed MailRelay insert conflict with a fresh read on the same
    connection and transaction. Only the winner stages delivery work.

## Enforcement and rollout

FD0034–FD0036 constrain checkout, provider calls and renewal dispatch. FD0037
checks the snapshot callback for composite page reads. Architecture tests check
the owning paths and ordering. Real PostgreSQL tests exercise replay after
restart, concurrent commits, cancellation and retry. Keep both positive controls
and rejected cases when extending these paths.

These changes do not reconstruct already processed activations or infer whether
a historic renewal key reached a provider. Reconcile such records with provider
history before changing them. Old weekly reminder references without a verifiable
schedule expire without delivery. Existing public HTTP schemas remain unchanged.
