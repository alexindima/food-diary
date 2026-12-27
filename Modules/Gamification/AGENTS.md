# Gamification Logical Module Guidelines

## Scope

Rules for `Modules/Gamification/`.

## Boundary

- Own achievement evaluation, awarding, reconciliation, administration, reads, achievement domain types, application ports, EF adapters, and owned EF configurations.
- Register the complete module through Infrastructure's `AddGamificationModule`; hosts remain composition roots.
- Keep `FoodDiaryDbContext`, historical migrations, snapshot and dead-letter replay coordination central. Generic claiming/retry live in shared Outbox.Infrastructure. Gamification's evaluation outbox record and EF mapping belong to its PersistenceModel project, using the shared Outbox.Abstractions contract. Preserve revision/coalescing and claim-release behavior.
- Read Meals, Dashboard, Users, and Lessons only through application-level capabilities.
- AchievementEvaluationOutboxReplayStream owns dead-letter queries and user-id preview metadata, registered once per scope through AddGamificationModule. The shared replay coordinator owns audit/reset/save/transaction; preserve revision and attempt-count semantics, and never save from the stream adapter.

## Tests

- Keep module-owned Application, Domain, and Infrastructure unit tests under `Modules/Gamification/tests/`.
- Keep HTTP, host, shared DbContext/integration, architecture, and cross-module tests central.

## Consumer boundary

Own achievement administration inputs/projections and administration commands/queries consumed by Admin. Keep aggregate mutations and handlers in Application. Contracts depend on Mediator, Results and scalar Users.Domain.Contracts. See `Contracts/AGENTS.md` and ADR 0033.

Both Revision and LockedBy fence every EF finalization, including failures. On a conflict, release only a changed revision still held by the original owner; preserve the new request timestamp, attempt count and failure metadata. Shared processing owns SaveChanges and durable-outcome logging.

## Scalar persistence boundary

PersistenceModel uses Users.Domain.Contracts for UserId. Its foreign User Cascade
relationship is composed by GamificationCrossModuleRelationships in central
Infrastructure after owned models. Keep local mappings and same-owner relationships
unchanged; do not restore a Users.Domain dependency to the model.

Application consumes scalar Users types through Users.Domain.Contracts and semantic
capabilities through Users.Contracts. Do not reference the aggregate-bearing
Users.Domain assembly for these types.

Scalar types AchievementMetric belong to Domain.Contracts.
Reference that owner directly without acquiring aggregate capabilities.

AchievementDefinitionLimits owns shared length limits. AchievementDefinition retains constant aliases for compatibility; Admin validators consume the narrow limits directly.

IAchievementEvaluationOutbox is the consumer enqueue capability used by Lessons.
It belongs to Contracts; processing and repositories remain internal
Abstractions. Preserve ambient transaction and coalescing behavior in its adapter.

Runtime writes and normal outbox processing use the owner context registered through
CreateModuleContext. Processors retain a shared-scope clean-entry callback before
claiming. Replay streams keep the central context for the existing audit/reset
transaction. User purge and image ownership reassignment retain their shared
transaction scope; they are not ordinary runtime repository dependencies.

Achievement replay uses GamificationDbContext registered through CreateModuleContext. The shared coordinator owns the transaction and saves the audit plus owner record through IUnitOfWork; keep stream adapters free of SaveChanges/commit and preserve revision on retry.

Definition and user-achievement stores and evaluation enqueue read the live
IModuleTransactionCoordinator.CurrentTransaction. The worker clean-entry callback
checks the shared scope through IModuleScopeGuard before each claim;
do not conflate that invariant with read-only transaction access.

The administration definitions query receives only IAchievementDefinitionReadModelRepository. AchievementDefinitionStore implements that projection alias on the same scoped adapter, preserving SQL ordering and distinct award counts; commands and evaluation retain their aggregate store. Query handlers must not map AchievementDefinition aggregates.

Shared outbox claiming, processing, policy, options and telemetry now belong to `Shared/FoodDiary.Outbox.Infrastructure` (see its AGENTS.md). Images, Notifications and Gamification Infrastructure reference that narrow runtime, never central Infrastructure, including transitively. Central Infrastructure retains replay coordination and the email adapter. The runtime checks `IModuleScopeGuard` on coordinated contexts; owner callbacks and dedicated-context clean-entry checks remain in force.

Use canonical FoodDiary.Modules.Gamification project identities and folder namespaces, including tests. Projects are siblings. Preserve historical migration metadata and relational schema.

Outbox evaluation dispatches ReconcileAchievementsCommand through ISender. The outbox engine owns saving and transaction/fencing; the request has no automatic transactional-command marker. AchievementMetricCollector shares metric calculation between reconciliation and the read-only overview. Use the profile calendar for awards and the requested calendar for display. Only reconciliation awards badges.

AchievementTarget binds metric to a positive integer threshold through streak-days, meal-count or article-count factories, without a new upper cap. Definition mutations and eligibility/grant calculations consume that target. Internal stored decoding retains historical thresholds; version/no-op behavior and scalar relational fields remain unchanged.
