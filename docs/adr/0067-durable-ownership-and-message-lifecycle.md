# 0067. Durable ownership and message lifecycle

Status: Proposed

Date: 2026-12-18

## Context

The observations in [0066](0066-ownership-and-replay.md) can outlive their original
checkout, editor, relationship or delivery attempt. A later observation must retain
enough information to decide which operation it is allowed to complete.

## Decisions

1. Preserve the Paddle checkout origin when a transaction updates the same record.
   Match the owner, provider, customer, local subscription, plan, agreement and time
   window. Never treat unrelated history as a reservation. Keep a conflicting
   activation and its payload in the exhausted inbox until reconciliation explicitly
   identifies that agreement. Do not grant access, replace checkout or purge the owner
   while this decision is pending.
2. Lock the Users row inside the serialized Billing transaction before reserving
   a new renewal. Commit the attempt and release the lock before provider HTTP.
   If closure wins, create no charge. Continue polling a known payment.
3. Apply one closed-account settlement policy for polling and webhooks. Record the
   payment, stop future renewals and withhold access. Replaying the same settlement
   after restoring the profile must not restart the canceled subscription.
4. Replace a product gallery and decide its cover in one domain operation. Compare
   the requested URL to every outgoing managed URL before detaching images.
   Retain an explicitly supplied independent URL when the new gallery is empty.
5. Only the editor that presents the pending proposal can receive its replacement
   token. Metadata-only lists preserve publication status without fetching draft JSON.
   Public discovery never issues edit tokens. Reject the ambiguous old token format
   even from forms opened before rollout. Reopen the editor for a fresh token.
6. Keep ordinary task reminders in the feed. Before a queued push attempt, validate
   the task, recipient, original invitation, deadline and status version. Discard stale
   references before transport. Do not turn a failed storage read into a rejection.
7. Store the accepted invitation ID on a task. Lock and recheck the same relationship
   before changing status or canceling. A second invitation between the same parties
   cannot authorize an earlier task. Backfill only a unique match at creation time.
8. A pending invitation email requires the same live invitation, normalized recipient
   and unexpired deadline on each dispatch. Skip obsolete work before submission.
   Already submitted messages are outside the local outbox's control.
9. Retire the subject and bodies on terminal MailRelay transitions, including
   exhausted retries. Retain only journal-approved subject and plain text for
   bug reports and admin replies. Preserve the payload of a retryable delivery.
   This policy does not retroactively erase existing terminal records.
10. Resolve suppression state in the message detail query. A reader must never
    hold its connection while renting another one from the same pool.
11. Read totals, groups and page rows inside one bounded read-only repeatable-read
    transaction. Keep enqueue conflict recovery on a fresh statement.

## Verification and rollout

The Billing, catalog, Dietologist and MailRelay architecture tests guard owner
boundaries. FD0038 through FD0043 guard serialized reservations, reader callbacks,
delivery references, external covers and draft edit tokens.
Use separate PostgreSQL contexts for contention and restart, a one-connection pool
for detail reads and concurrent writers for composite pages. Verify API summary
rejection and full editor round trips with pending steps, ingredients and photos.

Apply `BindClientTasksToInvitation` before updating the task writers and workers.
During a mixed-version rollout, older writers can still insert unbound tasks.
Drain those writers before enabling the new task workflows. Inspect ambiguous
records separately. Rolling back the migration removes stored task bindings.
Do not replay quarantined activations as fresh checkout events.
