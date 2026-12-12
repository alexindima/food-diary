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
  and can leave partial progress. These three markers describe existing
  execution, without enabling pipeline saving. For example, Users stages
  pending goals, joins a live trial grant and commits cleanup per account.
  Remove classified commands from the legacy list in WriteBoundaryTests.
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

## Replay after an uncertain response

Atomicity concerns one execution. A second HTTP request may arrive after the
first has committed. A client reuses the same key only for the same user action.
For a new HTTP creation, enable the POST filter and pass
`IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId)` from the
authenticated actor on the dispatched `IIdempotentAtomicCommand`. With a key,
the executor saves the result in the business transaction. During retention a
matching retry replays that result, while a changed payload conflicts. Without a
key the handler still runs atomically and each request represents a new action.
See [ADR 0052](../adr/0052-backend-transaction-and-delivery-reliability.md).

Exercise creation and meal creation/repeat use this protocol. The remaining
legacy HTTP actions in HttpWritePolicyTests lack this common wiring. Individual
owners may have other guarantees. Review their semantics before migrating.
Keep external transports out of retried handlers. Use the outbox for durable
delivery, with provider deduplication where supported.

Link PostgreSQL failure tests to requests with `[WriteGuarantee("CommandName")]`.
The guard checks these links for immediate-write handlers and receipt commands.
`trace_backend_flow` exposes commit ownership, conditional replay and test links.
Unknown markers, stale graphs and ambiguous declarations require source review.
An evidence link identifies a test and does not assert that it passed.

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
