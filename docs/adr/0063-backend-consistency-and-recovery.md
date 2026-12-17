# 0063. Backend consistency and recovery

Status: Proposed

Date: 2026-12-16

## Context

With split SQL reads, an update between the parent and child queries produced
a meal containing the previous total and the new servings. Its revision matched
neither committed version. A failed administrator update also emitted a success
event before saving. Dependency tests alone could not detect either failure.

## Decision

1. Read editable content and its revision, or a breakdown and its total, from
   one committed version. A single statement, a bounded read-only snapshot, or
   an explicit version recheck can supply that guarantee. A query inside an
   existing read snapshot shares its transaction, query count and deadline.
   Keep reads on the shared connection sequential.
2. Order SQL pages by a unique key after the requested sort. For tied keys,
   verify that the concatenated pages equal the ordered identities on a fixed
   dataset. For joins, check uniqueness per result row. A parent ID can occur
   more than once. FD0030 recognizes local ordering expressions and cannot
   prove database uniqueness. Offset paging still permits shifts on insertion.
3. Project the fields a query needs through a read-only port. Separate
   mutation capabilities and mark them with IWriteCapability. Test the number
   and purpose of SQL reads for high-traffic endpoints.
4. Check the editor's observed revision against the owned row before replacing
   a child collection, even when the replacement is empty. Account for legacy
   fields which can implicitly replace children. Test that conflicting edits
   schedule no cleanup. Preserve scalar-only edits when rolling out this check.
5. Emit structured diagnostic success through the scoped post-commit logger.
   A rolled-back attempt emits nothing. The queue can lose diagnostics during
   shutdown or overload. Store mandatory history with the business transaction.
6. Keep remote mutations outside retrying database transactions. Images hold
   bounded PostgreSQL session advisory locks during storage I/O, which occupies
   a connection. Recheck ownership, object key and state under a short row lock
   before committing. Fence deletion, transfer and purge with matching locks.
7. Advance sequential intake only after durable processing or isolation of an
   authenticated permanent rejection. Retain a bounded envelope and deduplicate
   replays. Leave storage failures unacknowledged. Run pending refund recovery
   independently of intake. Follow the [Stars runbook](../backend/TELEGRAM_STARS.md).
8. Build worker tests through the host composition root and resolve dependencies
   acquired later by worker loops and mediator dispatch. Mock external effects
   at their transport boundaries.

## Consequences and rollout

FD0030 and FD0031 cover local SQL ordering and injected mutation capabilities.
Architecture tests cover registration and contracts. Provider-backed tests
exercise interleavings, rollback, delivery and retry. An alternative global
transaction per request would include remote calls and unrelated reads. Scope
snapshots and locks to the operations that need them.

No schema migration is required. Confirm gallery editors send their observed
revision. Deploy compatible API, JobManager and bot versions together. Drain
old deletion and image-promotion workers before enabling the new storage flow.
Check quarantined Stars receipts, pending refund cancellations, storage deadlines
and read snapshot metrics. Preserve receipt rows across rollback and reconcile
outstanding cancellations before returning to an older worker.
