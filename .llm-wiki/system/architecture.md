---
id: system.architecture
kind: system
status: current
sources:
  - docs/adr/0058-browser-sessions-in-the-existing-api.md
  - docs/backend/BROWSER_SESSIONS.md
  - docs/adr/0054-independent-commit-verification-and-notification-reconciliation.md
  - docs/adr/0052-backend-transaction-and-delivery-reliability.md
  - docs/adr/0064-backend-recovery-and-concurrency.md
  - docs/adr/0048-atomic-command-and-nutrition-boundaries.md
  - docs/adr/0041-owner-requests-for-module-use-cases.md
  - docs/adr/0039-presentation-contracts-and-mappings.md
  - docs/ARCHITECTURE.md
  - docs/BACKEND_MODULE_MAP.md
  - docs/adr/0038-read-model-composition.md
  - docs/adr/0040-hydration-runtime-context-pilot.md
  - docs/adr/0042-shared-runtime-persistence-session.md
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
  - Tooling/tests/FoodDiary.ArchitectureTests/BackendModuleManifestTests.cs
  - Tooling/tests/FoodDiary.ArchitectureTests/ProjectDependencyMatrixTests.cs
---

# System Architecture

FoodDiary combines a primary modular monolith with separately deployed mail
services and adapter hosts. The complete runtime inventory and layer rules live
in [the architecture document](../../docs/ARCHITECTURE.md).

## Runtime Shape

- `FoodDiary.Web.Api` hosts the primary ASP.NET Core API.
- `FoodDiary.Web.Client` is the Angular web client.
- `FoodDiary.JobManager` runs scheduled and background work.
- `FoodDiary.Telegram.Bot` is a separate transport adapter.
- MailRelay and MailInbox have separate hosts and databases.
- BugTriage owns a separate bug queue and consumes MailInbox through its client;
  code investigation and draft publication run on a local workstation.
- PostgreSQL, RabbitMQ, and Redis provide persistence, messaging, and caching.

User and admin browser sessions remain inside the existing API; no BFF host is
added. Identity stores hashed opaque session proofs, while Presentation owns
HttpOnly cookies and browser request checks. Admin SSO and direct credential
confirmation issue the same fixed-lifetime admin cookie. Per-tab impersonation
uses separate cookies. Telegram bot bearer transport and explicit Mini App token
mode remain supported. See [ADR 0058](../../docs/adr/0058-browser-sessions-in-the-existing-api.md).

Ordinary browser renewal uses a persisted eligibility flag and an atomic
Identity-owned expiry update fenced by owner, proof, security version, previous
expiry and revocation. Ordinary sessions have no absolute maximum by default;
admin and unclassified sessions stay fixed. The policy, optional absolute cap
and eligibility migration are described in
[browser sessions](../../docs/backend/BROWSER_SESSIONS.md); no host, storage
service or HTTP wire shape is added by renewal.

## Boundary Model

Notifications owns subscription mutation and the per-user database lock.
Its application port declares the transaction requirement through
FoodDiary.Application.Contracts. The outbox sender reads eligible devices
without holding this lock across the provider call.

[Proposed ADR 0064](../../docs/adr/0064-backend-recovery-and-concurrency.md)
links the regression tests for financial recovery, catalog edits, consistent
reads, image references, recipe expansion and Web Push scheduling. Check the
owning tests and deployment prerequisites when changing these flows.

Primary backend dependency direction is inward:

```text
Host -> Presentation / Application modules / Infrastructure / Integrations
Presentation -> Application modules
Application modules -> Abstractions / Domain
Infrastructure and Integrations -> Abstractions / Domain
```

This is a layer overview. Approved in-process application APIs and module
persistence-model composition add explicit edges in the matrix below. ADR 0029
records the persistence capability checks, narrow Hydration adapter, mandatory
Dashboard reader and command-specific Initializer composition. A shared context
does not grant foreign aggregate write ownership.

ADR 0038 places complex cross-module SQL reads in `FoodDiary.ReadModel.Composition`.
Hosts register this read-only assembly through module ports; modules never reference
it. Module Infrastructure projects have zero direct foreign Domain references.
SQL joins and pagination remain in the database; shared persistence remains a
runtime coupling. Architecture tests forbid tracked reads and writes in composition.

The executable project-reference allowlist is enforced by
[`ProjectDependencyMatrixTests`](../../Tooling/tests/FoodDiary.ArchitectureTests/ProjectDependencyMatrixTests.cs).

Provider COMMIT verification is shared through
`Shared/FoodDiary.Persistence.PostgreSql` without moving transaction or retry
ownership between callers. Visible authenticated clients reconcile notifications
every 30 seconds and on visibility recovery, supplementing SignalR hints across
processes. MailRelay can start its PostgreSQL polling fallback while RabbitMQ is
unavailable; core API startup does not depend on mail readiness. See
[ADR 0054](../../docs/adr/0054-independent-commit-verification-and-notification-reconciliation.md).
The folder-module API graph is stored in
[`module-dependencies.json`](../../docs/architecture/module-dependencies.json).
The unified inventory, ownership, cross-layer mappings, physical isolation and
enforceability for the current folder and extracted modules live in
[`backend-modules.json`](../../docs/architecture/backend-modules.json). Generated
module pages keep business API edges, abstraction contracts and host/composition
consumers separate and explicitly label analysis limitations.

Owner runtime contexts join the scoped host unit of work through
`IModuleContextFactory`. WeeklyGoals consumes `IModuleTransactionCoordinator`
without referencing central Infrastructure. Meals also delegates recognition
transactions to this contract while retaining its intermediate receipt flush and
owner-context purge. Products and Recipes delegate Serializable mutations and live
transaction access to the same coordinator, using owner contexts for their purge participants. This preserves shared transactions and
migrations; it does not introduce independent databases. See ADR 0040.

ADR 0042 separates the scoped participant registry (PersistenceSession) and
shared audit/email/replay runtime model (SharedRuntimeDbContext) from the lazy
complete migration/read model (FoodDiaryDbContext) inside Infrastructure.
Owner contexts and composed reads retain one managed transaction; no schema or
migration assembly change is introduced.

## Placement Rule

Use the [backend module map](../../docs/BACKEND_MODULE_MAP.md) before placing
backend code. Hosts are composition roots, presentation owns HTTP transport,
application owns use cases, infrastructure owns persistence implementations,
integrations owns external adapters, and domain owns business invariants.

Test projects follow their component owners (ADR 0047). The mixed root
Application.Tests and Domain.Tests projects are retired. Domain invariants live
in module suites; shared tests must not acquire business-module dependencies.
Meals owns the real Recipe-to-Meal snapshot compatibility test with an explicit
test-only Recipes.Domain reference. Common test settings live in Tooling/Testing.

## Reusable HTTP contract boundary

ADR 0039 separates owner Presentation.Contracts (wire DTOs) from Presentation.Mappings (pure response transformations). Module Presentation assemblies no longer reference foreign controller assemblies. Mappers consume narrow application/scalar contracts and DTOs; Dashboard public snapshot/query declarations now live in Dashboard.Contracts. The exact project matrix and PresentationContractBoundaryTests enforce these boundaries.

Billing delegates command transaction/save/retry/reset and live transaction access
to IModuleTransactionCoordinator; it retains owner duplicate translation before
cleanup and its separate checkout lease. See ADR 0040.

Wearables consumes the narrow IModuleSessionCoordinator and has no direct or transitive central Infrastructure dependency. The central session coordinator retains a separate advisory lease, one provider callback, durable intermediate saves and final unit-of-work persistence. Transaction retries must never replay provider calls. See ADR 0040 and the runtime-context dependency inventory.

ADR 0041 makes owner Contracts requests the public boundary for the migrated
Admin, Ai, Billing, BodyMetrics and ContentReports use cases. Consumers dispatch through ISender;
owner Application handlers implement the operations. Technical ports remain
explicit exceptions. Nested mutations preserve caller-owned commits, and Billing
references Marketing.Contracts for conversion recording. Request-boundary and
transaction tests complement the project-reference matrix.

## Explicit atomic command execution

ITransactionalCommand retains save-after-handler semantics. IAtomicCommand opts a
top-level retry-safe handler into one transaction with its coordinated save through
IAtomicCommandExecutor. CreateMeal, RepeatMeal, UpdateMeal and CorrectMeal pair
meal writes with achievement evaluation in this mode. Date edits go through
MealDateChange so even same-UTC-day changes can update a local streak. Diary
transfer queues one evaluation for the target in the caller transaction when
meals move. Recognition creation retains its own serialized transaction and local
handler call. Post-commit actions
flush only after commit. See ADR 0048.

Recipes Domain owns the scalar RecipeNutritionPolicy used by application and read
composition. FD0018 rejects write/tracking/SQL capabilities in composed readers;
FD0016 also reviews shared context factories, tracker access and direct ADO methods
in module adapters. These are engineering guardrails, not a database security sandbox.

## Transaction and delivery reliability

Every handled command declares an ownership policy. The [write reliability guide](../../docs/architecture/ai-development-reliability.md)
distinguishes staged and caller-owned operations, pipeline saves, independent
commits and external effects. For a keyed create, check the conditional atomic
or serializable receipt path, the controller's forwarding of the actor and
the PostgreSQL regression linked to the fully qualified command.

[ADR 0052](../../docs/adr/0052-backend-transaction-and-delivery-reliability.md)
defines verified COMMIT outcomes, durable CreateMeal/RepeatMeal receipts, outer
command cleanup, explicit save priorities and rejection of enlistment during save.
Users owns separate account, preferences and nutrition records with independent
concurrency versions. Dashboard reads share a read-only repeatable snapshot with
a deadline, query budget and exported measurements. A filtered unique index
enforces one active fasting plan per user. Checkout replay uses the original
invoice deadline. Stars subscription state ordering is scoped to the invoice,
independent of payments extending the paid period. MailRelay counts expired
leases toward the attempt limit and allows MX failover only before sending.
WebPush persists completed subscriptions before retries.
Remote delivery retains crash windows with at-least-once semantics. The two schema
migrations require a coordinated release with writers stopped.
