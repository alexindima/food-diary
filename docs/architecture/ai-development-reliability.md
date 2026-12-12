# AI development reliability

Module boundaries constrain changes, but do not prove runtime correctness. Prefer
compiler-enforced local rules and executable boundary tests to additional layers.

## Meaningful domain types

Use validated immutable values where identity, units, date semantics or combined
invariants matter. Preserve scalar wire and persistence representations at their
boundaries. The [backend primitive types review](PRIMITIVE_TYPES.md) records
module priorities and the verified Hydration, WeeklyGoals, BodyMetrics, quantity,
profile and Billing boundaries. Owning application writes use typed entry points;
retained scalar methods are explicit compatibility adapters. Meals and Recipes
quantity mutations expose only their source-specific types, protected by architecture
tests. Scalar wire and storage contracts remain compatible.

## Failure handling

FD0019 rejects discarded FoodDiary `Result`/`Result<T>` expressions, including
awaited results, unawaited Task/ValueTask results and explicit discard assignments,
in module Application source. Handle or propagate failures. A deliberate best-effort
exception requires a local suppression with an explanation; do not disable the rule
for the entire module. This rule is not a proof that an assigned result is handled
correctly on every control-flow path.

## Transaction ownership

- [ConsumerTransactionBoundaryTests](../../Tooling/tests/FoodDiary.ArchitectureTests/ConsumerTransactionBoundaryTests.cs)
  lists the reviewed HTTP and job entrypoints allowed to own a pipeline
  transaction in public module contracts. Foreign Application modules cannot
  acquire them. A plain `IRequest<T>` says nothing about the timing of writes.
- For each new command choose one owner. `IStagedCommand` leaves tracked changes
  for its caller to save. `IRequiresTransaction` needs a caller transaction
  already in progress. `IIndependentlyCommittedRequest` performs its own commits
  and can leave partial progress. `IExternalEffectRequest` calls a provider and
  requires checking the provider outcome before replay. These markers describe
  behavior without enabling pipeline saving. Every handled command must have
  exactly one policy, including commands declared in module contracts.
  `WriteBoundaryTests` checks all command handlers without a legacy exemption.
- `ITransactionalCommand` saves tracked changes after a successful handler. It
  does not wrap arbitrary SQL executed inside the handler in that save transaction.
- `IAtomicCommand` includes handler execution and saving in one transaction. Meals
  handlers that acquire `IMealAchievementEvaluationRequest` must use this mode:
  its provider writes SQL immediately. `AtomicMealBoundaryTests` discovers those
  constructor dependencies and requires atomic requests. Moving this dependency
  behind another service requires a fresh boundary review and integration test.
- Mark port methods requiring a live transaction with `[RequiresTransaction]`.
  FD0023 checks direct uses from application handlers, including method groups.
  Ensure the provider actually joins the transaction before issuing SQL. The
  compiler cannot follow arbitrary service calls or prove database enlistment.
  For example, both invitation handlers use the narrow Users role grant. A
  failure during notification persistence rolls back the role, security version,
  collaboration audit and invitation. Only the UI hint runs after commit.

## Concurrent reads and edits

The isolation level must cover the data used to build a result. For
adopting a plan or producing its shopping list, read visibility, days,
meals and allowed recipe snapshots inside the same transaction. Use
`IMealPlanCatalogTransactionRunner` for an unkeyed operation and
`ISerializableReplayableCommand` for the receipt path. A serialization
retry can see a newer version or a withdrawn plan. A successful result must
correspond to one complete, visible version. See
[MealSnapshotConcurrencyTests](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/MealSnapshotConcurrencyTests.cs).

Read both weekly intervals, goals and measurements inside one bounded
`IReadSnapshotExecutor` call. Derive meal counts from the same nutrition
buckets. Keep the query and elapsed time limits explicit and test changes
at the local calendar boundary.

For a long-lived edit, also carry the revision the editor actually saw.
AI prompt creation omits the expected revision. Editing compares it to
the current text and activation state before applying changes. PostgreSQL
row versioning protects the remaining read-to-commit window. On a conflict
reload the current version and review the draft before saving again.

## Diary transfer and concurrent writes

The Telegram transfer locks the two accounts in stable order, moves their diary
data and retires the source. A foreign key still accepts the source ID. The
[PostgreSQL insert guard](../../FoodDiary.Infrastructure/Migrations/20261212132432_GuardDiaryOwnership.cs)
takes a shared lock on the non-deleted owner in the inserting transaction.
A write that commits first is included in the transfer. A late insert fails with
SQLSTATE `FD001`, mapped to HTTP 409. The inactive system catalog owner remains
valid. A new transfer participant needs a migration covering its tables and an
entry in [the ownership checks](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/HttpCreationReplayTests.ConcurrentChanges.cs).

Use `xmin` for existing measurements, meals, products, recipes and water entries.
User-initiated image deletion carries the authorized owner into the delete
predicate. On conflict the transaction also rolls back object deletion work.
Keep ownerless orphan cleanup separate. See [the concurrent HTTP tests](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DiaryTransferOwnershipTests.cs).

## Push subscription ownership

Take the user lock before reading subscriptions for registration, renewal
or removal. Hold it through the atomic commit, including when the user has
no subscriptions. Quota eviction runs under that lock. Never hold the lock
across a delivery attempt. A provider rejection concerns the exact device
registration used for that attempt. Delete conditionally and skip renewed
or busy registrations. Keep automatic cleanup out of the tracked changes
used to acknowledge an outbox batch. Delivery remains at least once.
See [WebPushRegistrationConcurrencyTests](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/WebPushRegistrationConcurrencyTests.cs).

## Replay after an uncertain response

[The HTTP replay table](../backend/BACKEND_API_CONTRACT_GOVERNANCE.md#idempotent-write-policy)
lists key and recovery behavior per route. Use the matched route for both
reservation and request digest. Keep opaque resource identifiers distinct.

Atomicity concerns one execution. A second HTTP request may arrive after the
first has committed. A client reuses the same key only for the same user action.
For a new receipt-backed HTTP creation, set `ReplayCommitted = true` on the POST filter and pass
`IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId)` from the
authenticated actor on the dispatched `IIdempotentAtomicCommand`. With a key,
the executor saves the result in the business transaction. During retention a
matching retry replays that result, while a changed payload conflicts. Without a
key the handler still runs atomically and each request represents a new action.
See [ADR 0052](../adr/0052-backend-transaction-and-delivery-reliability.md).

Use `IReplayableCommand` for a staged handler that needs the atomic executor
only when a key is supplied. Use `ISerializableReplayableCommand` when the
keyed path must preserve serializable isolation. Keep the original unkeyed
behavior in both cases. A nested call cannot claim a new receipt. Keep
external transports out of replayable handlers. A direct dependency on a
transaction-only port always requires an unconditional transaction.

When a busy cache lease outlives a successful commit, only authenticated
actions with this opt-in can enter receipt-only mode. The controller requires
an `IReplayableCommand` carrying that mode and the request's user. The executor
reads the committed receipt without invoking the handler or claiming another
lease. A mismatched actor, request digest or result type conflicts. Missing
or expired evidence returns `Idempotency.InProgress`. Neither path may change
the original reservation. Do not perform business side effects in controller
mapping or validation. A replay returns the original response snapshot, so
consider retention and changes to access when choosing the response.

The SPA and admin share `replayableCreate` for receipt-backed operations. An
omitted or blank key is replaced with one UUID before creating the request. Build
one payload per action, including timestamps. The helper makes at most one
automatic retry for a lost lease or an uncertain network or gateway response.
Reusing the returned observable keeps the original key. A new invocation normally
creates a new action. After an uncertain hydration response, the dashboard
refreshes the total and retains the original request for the same day and
amount until success or a definite rejection. A snapshot cannot identify
which request contributed to a total. This retry state belongs to the open
page and is discarded on navigation. Keep the original key and payload for
any explicit retry.
A business conflict is terminal. Natural-key actions in `HttpWritePolicyTests`
have separate unique indexes or domain receipts. They can return a conflict
on a repeated POST. The tests compare the reviewed key columns and filters
with the actual EF model.

Link PostgreSQL failure tests to requests with a fully qualified command name
in `[WriteGuarantee("FoodDiary.Modules.Example.Application.Commands.Create.CreateCommand")]`.
The guard checks these links for immediate-write handlers and receipt commands.
`trace_backend_flow` exposes commit ownership, conditional replay and test links.
Unknown markers, stale graphs and ambiguous declarations require source review.
An evidence link identifies a test and does not assert that it passed.

## Background delivery and recovery

- Restore and administrative reactivation reconcile subscription access before
  issuing a principal. Billing takes the same user lock as a payment or refund
  inside the caller's transaction. Users applies the result to the tracked
  account. Preserve independently granted access and the Stars expiration date.
  Replaying an already processed payment is insufficient to repair roles.
- A weekly reminder belongs to the scheduled local date. Allow up to 30 minutes
  to catch the last scheduled time after midnight, including Sunday night.
  Lock and reread selected goals in the same transaction that persists their
  notification and progress. Use the same lock key as the settings editor.
- Client task reminders keep one UTC cutoff per run and drain the first
  unsent page in separate transactions. Advancing a page offset after a commit
  would skip tasks because successful rows leave the result set.

- Creation and both acceptance paths acquire the same transaction-scoped
  client lock before checking mutable state. Creation reads accepted and
  pending statuses in one statement. Acceptance rereads the invitation and
  rejects an existing active relationship before granting roles or notifying.
  A partial unique index also enforces a single accepted relationship. The
  [migration](../../FoodDiary.Infrastructure/Migrations/20261212105622_EnforceSingleActiveDietologist.cs)
  locks out concurrent writes and revokes every accepted relationship for
  clients with multiple accepted invitations before creating the index in
  the same transaction. It preserves invitation history, pending invitations
  and single accepted relationships. Rolling back removes the index without
  restoring access. Affected clients must authorize a relationship again.
- Fasting stores a processing watermark on the occurrence. Cleanup of the
  notification feed cannot reset progress. The migration initializes active
  sessions at migration time to avoid replaying historical reminders.
  Concurrent changes to the target duration or check-in invalidate the same
  save as the feed and push outbox. The next run reads the new schedule.
- Billing inbox transitions acquire the application serialization key and then
  lock the inbox row by immutable ID before rechecking eligibility. Always use
  this order for processing, duplicate-payment reconciliation and failure.
  A provider event can gain a user association between attempts.
  The tenth failure leaves the event failed with no scheduled attempt.
  Redelivery of the same provider event cannot reactivate it.
- Cancellation email and Telegram each have a separate ten-attempt budget.
  Retry delays start at two minutes and cap at one hour. Telegram records
  dispatch before the external call. A definite rejection can be retried.
  Missing confirmation remains pending review, including a crash after
  recording dispatch and before making the call.
- Inspect the [worker signals and queue metrics](../../infra/observability/README.md)
  when a job is disabled, partly successful or overdue. Success of the scheduler
  alone does not establish delivery.

For a terminal event, identify the row by its internal ID and confirm the
provider outcome and the local payment, access, notification or outbox state.
Repair the underlying failure first. For an unconfirmed Telegram dispatch,
a missing local acknowledgement is insufficient evidence to resend. If delivery
is confirmed, record handling and clear the dispatch marker together. If the
outcome cannot be established, leave the marker and escalate for manual review.

Only after an authorized decision to requeue, isolate the affected consumer,
lock and reread that one row in a transaction. Recheck the expected status,
attempt count and absence of completion. Record the decision and previous
values in the incident log without payloads. For a failed webhook reset its
attempt count and set its next attempt to the current UTC instant. Retain the
original event ID. For a cancellation reset only the selected channel's count
and next attempt. Clear a Telegram dispatch marker for retry only with evidence
that delivery did not occur. Verify exactly one affected row before commit.
Resume the consumer and verify the outcome, error counters and queue age.

Moderation workers distinguish a paused processor from an empty queue.
Inspect the oldest eligible revision and delayed checks together with the
last completed poll. The cancellation Telegram client does not follow redirects.
Only explicit rejection allows automatic redelivery after dispatch.

## Executable evidence

| Guarantee | Evidence source |
| --- | --- |
| Discarded Result expressions fail compilation; unrelated values and explicit suppressions remain valid | [IgnoredResultAnalyzerTests](../../Tooling/tests/FoodDiary.Analyzers.Tests/IgnoredResultAnalyzerTests.cs) |
| Reviewed public pipeline entrypoints | [ConsumerTransactionBoundaryTests](../../Tooling/tests/FoodDiary.ArchitectureTests/ConsumerTransactionBoundaryTests.cs) |
| Direct calls to ports requiring transactions | [FD0023 fixtures](../../Tooling/tests/FoodDiary.Analyzers.Tests/RequiresTransactionAnalyzerTests.cs) |
| Explicit command ownership and integration evidence | [WriteBoundaryTests](../../Tooling/tests/FoodDiary.ArchitectureTests/WriteBoundaryTests.cs) |
| Authenticated operation forwarding on HTTP creation | [HttpWritePolicyTests](../../Tooling/tests/FoodDiary.ArchitectureTests/HttpWritePolicyTests.cs) |
| Invitation rollback and exercise retry semantics | [WriteReliabilityRegressionTests](../../Hosts/tests/FoodDiary.Web.Api.IntegrationTests/WriteReliabilityRegressionTests.cs) |
| Immediate meal evaluation writes require atomic handler execution | [AtomicMealBoundaryTests](../../Tooling/tests/FoodDiary.ArchitectureTests/AtomicMealBoundaryTests.cs) |
| Foreign repositories are detected after sibling-project relocation; empty discovery fails | [ArchitectureSourceDiscoveryTests](../../Tooling/tests/FoodDiary.ArchitectureTests/ArchitectureSourceDiscoveryTests.cs) |
| Failed transaction attempts discard staged entities, outbox state and callbacks; image-reference races preserve integrity | [BoundaryReliabilityIntegrationTests](../../Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/BoundaryReliabilityIntegrationTests.cs) |
| Achievement processing respects lease ownership | [AchievementLeaseOwnershipIntegrationTests](../../Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/AchievementLeaseOwnershipIntegrationTests.cs) |

These references identify executable evidence; they do not claim a test was run
for a particular change. Record actual test execution with each delivery. Changes
to a boundary must cover applicable rollback, cancellation, duplicate delivery and
concurrency scenarios with the real persistence provider. Do not infer coverage
of one boundary from tests of another.

`ArchitectureDocumentationTests` checks local links in this document and the main
architecture guide. Negative scanner fixtures prove the guard detects representative
violations; they are not a proof that all possible C# constructs are recognized.
