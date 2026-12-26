---
id: module.primary-backend
kind: module
status: current
sources:
  - docs/adr/0054-independent-commit-verification-and-notification-reconciliation.md
  - docs/adr/0052-backend-transaction-and-delivery-reliability.md
  - docs/adr/0048-atomic-command-and-nutrition-boundaries.md
  - docs/ai/remaining-consumer-boundaries.md
  - docs/adr/0039-presentation-contracts-and-mappings.md
  - Shared/FoodDiary.Application.Runtime/AGENTS.md
  - Shared/FoodDiary.Application.Contracts/AGENTS.md
  - Shared/FoodDiary.Audit.Contracts/AGENTS.md
  - Shared/FoodDiary.Authentication.Contracts/AGENTS.md
  - Shared/FoodDiary.Email.Contracts/AGENTS.md
  - Shared/FoodDiary.Nutrition.Contracts/AGENTS.md
  - Shared/FoodDiary.Outbox.Management.Contracts/AGENTS.md
  - Shared/FoodDiary.Domain.Primitives/AGENTS.md
  - docs/adr/0027-retire-shared-domain-assemblies.md
  - FoodDiary.Infrastructure/AGENTS.md
  - docs/adr/0040-hydration-runtime-context-pilot.md
  - docs/adr/0042-shared-runtime-persistence-session.md
  - FoodDiary.ReadModel.Composition/AGENTS.md
  - docs/adr/0038-read-model-composition.md
  - Shared/FoodDiary.Integrations.Http/AGENTS.md
  - Shared/FoodDiary.Email.MailRelay/AGENTS.md
  - Modules/Admin/Infrastructure/AGENTS.md
  - Modules/AiPromptTemplates/AGENTS.md
  - Modules/Billing/Infrastructure/AGENTS.md
  - FoodDiary.Presentation.Api/AGENTS.md
  - FoodDiary.Web.Api/AGENTS.md
  - docs/BACKEND_MODULE_MAP.md
  - docs/backend/BACKEND_MODULE_OWNERSHIP.md
  - docs/architecture/backend-modules.json
---

# Primary Backend

The primary backend is feature-first within an explicitly layered modular
monolith. Read the scoped `AGENTS.md` for every project touched by a change.

## Project Responsibilities

| Concern | Project |
| --- | --- |
| Domain behavior and invariants | Owning module Domain project; generic values and guards in `FoodDiary.Domain.Primitives`. The former central and Nutrition assemblies are retired under ADR 0027. |
| Application-facing ports and models | Owning module contracts plus narrow shared contract projects under `Shared/` |
| Cross-cutting application execution pipeline | `FoodDiary.Application.Runtime` |
| Business use cases | Owning module Application project under `Modules/<Module>/Application`; legacy assembly names may remain |
| Billing use cases | `Modules/Billing/Application` handles subscriptions and cancellation confirmations through EmailTemplates and the transactional outbox |
| Marketing use cases | `Modules/Marketing/Application` |
| Body measurements | `Modules/BodyMetrics` application, Domain, ports, repositories and mappings; Users-owned identity seam |
| AI use cases and usage | `Modules/Ai` owns provider calls, preview rendering, consent checks, quotas and recognition jobs |
| AI prompt catalog | `Modules/AiPromptTemplates` owns text, revisions, validation and cached localized resolution |
| Admin orchestration and impersonation | `Modules/Admin`: application, ports, independent impersonation domain, adapters and explicit persistence model; catalog commands go to EmailTemplates and AiPromptTemplates, role changes go to Users and shared SSO stays central |

| Product catalog and mutation ownership | `Modules/Products` Domain, application, ports/contracts, persistence model, adapters and focused tests; the narrow Products FoodQuality assembly owns the reusable formula. Products/Recipes mutation uses Serializable transactions with whole-attempt retries under ADR 0035. |
| Meal diary aggregate ownership | `Modules/Meals/Domain` owns Meal, items, AI sessions/items and meal-only value types; scalar IDs/enums use Domain.Contracts, external EF relationships use central composition, and shared context/migrations remain central |
| EF Core persistence | Owner module Infrastructure contains runtime contexts and adapters; `Shared/FoodDiary.Persistence.Runtime` owns coordinated transactions and unit of work; `FoodDiary.Infrastructure` retains migration composition |
| Cross-module SQL read projections | `FoodDiary.ReadModel.Composition`, registered by API, JobManager and Initializer through module read ports; no module references this assembly |
| External providers and service clients | Owner module Infrastructure; MailRelay transport in `Shared/FoodDiary.Email.MailRelay`; provider-neutral HTTP primitives in `Shared/FoodDiary.Integrations.Http` |
| HTTP and SignalR transport | Owning module Presentation projects; reusable transport primitives in `FoodDiary.Presentation.Api` |
| Composition, middleware, and hosting | `FoodDiary.Web.Api` |

The detailed placement table is canonical in the
[backend module map](../../docs/BACKEND_MODULE_MAP.md).

`Shared/FoodDiary.Persistence.PostgreSql` owns provider-specific COMMIT outcome
verification. Coordinated persistence, independent AI transactions and outbox
claims consume it directly while retaining their context, save and retry
ownership. This provider-only extraction adds no HTTP contract or schema. See
[ADR 0054](../../docs/adr/0054-independent-commit-verification-and-notification-reconciliation.md).

Scheduled user cleanup without a valid explicit successor preserves only the
source-owned recipe dependency closure and products still referenced by surviving
content. Owner participants transfer those rows and their legacy/gallery images
to the reserved inactive system principal before deleting unrelated user data.
The transfer preserves visibility; the principal has no credentials or roles and
is excluded from human administration. Strict owned-fixture cleanup still refuses
foreign-linked content. ADR 0054 records the ordering, atomicity and retention limits.

Owner adapters lock source recipe rows and then product rows before authoritative
reference selection. ADR 0054's RecipeLikes reference migration must run through
the normal writer-stopped Initializer upgrade before the matching application release.

## Module Interaction

Sharing a `DbContext` does not grant shared write ownership. Cross-module
mutations go through the owning module, while composed reads use explicit
projection or read-service contracts. Ownership and the interaction allowlist
are defined in
[`BACKEND_MODULE_OWNERSHIP.md`](../../docs/backend/BACKEND_MODULE_OWNERSHIP.md).
The machine-readable inventory and cross-layer vocabulary mappings are defined
in [`backend-modules.json`](../../docs/architecture/backend-modules.json). Use
the generated module page to distinguish business API dependencies,
abstraction-contract dependencies, host consumers and boundary enforceability.

Adapter capabilities are reviewed in `docs/architecture/persistence-capabilities.json`.
All 29 owner contexts participate in the shared scoped unit of work through
`IModuleContextFactory`. WeeklyGoals and Meals use `IModuleTransactionCoordinator`
for top-level transactions while retaining their owner locks. Products and Recipes use its
Serializable operation with whole-attempt retries; their purge participants now use owner contexts. Central migration composition
and foreign-write restrictions remain. ADR 0042 gives PersistenceSession the scoped participant registry and separates the shared audit/email/replay runtime context from the lazy complete migration/read context in separate runtime and migration assemblies. See ADRs 0040 and 0042. BCL-only transport helpers live in
`Shared/FoodDiary.Integrations.Http`; consult the canonical architecture document
and ADR 0029 for the remaining isolation limits.

Prefer the narrowest repository contract suitable for a use case:

- read models for projections and summaries;
- lookup repositories for existence checks;
- read repositories for domain aggregate workflows;
- write repositories for tracked mutations.

## Common Change Path

For a keyed write, check the route policy in the API governance table.
The presentation filter shares one canonical matched path between its cache
key and request hash. Keep the owner and payload checks on receipt replay.
Session refresh uses its own rotation rules.

For a backend feature, inspect in order:

1. Domain invariant and ownership.
2. Application command/query and abstractions.
3. Infrastructure or integration implementation.
4. Presentation request, response, mapping, and controller.
5. Host registration only when composition changes.
6. Unit, integration, contract snapshot, and architecture tests.

Admin consumes billing provider names, moderation status and achievement metrics from owner Domain.Contracts. ContentReports consumer Contracts uses its scalar owner without referencing aggregate Domain. See docs/ai/admin-scalar-boundaries.md.

Module Application projects have no direct foreign aggregate Domain references.
Cycles read-model enums belong to dependency-free Cycles Domain.Contracts;
see docs/ai/application-domain-boundaries.md for scope and transitive limitations.

## Reusable HTTP contract boundary

ADR 0039 separates owner Presentation.Contracts (wire DTOs) from Presentation.Mappings (pure response transformations). Module Presentation assemblies no longer reference foreign controller assemblies. Mappers consume narrow application/scalar contracts and DTOs; Dashboard public snapshot/query declarations now live in Dashboard.Contracts. The exact project matrix and PresentationContractBoundaryTests enforce these boundaries.

Template requests are in EmailTemplates.Contracts and AiPromptTemplates.Contracts.
Billing queues subscription messages. Identity.Contracts owns login-event requests. Weight and
waist reads are in BodyMetrics.Contracts. Admin uses an impersonation-only token
issuer. Image cleanup/ownership and product/recipe/cycle errors use existing narrow
owner contracts. See [the extraction](../../docs/ai/remaining-consumer-boundaries.md).

Billing delegates command transaction/save/retry/reset and live transaction access
to IModuleTransactionCoordinator; it retains owner duplicate translation before
cleanup and its separate checkout lease. See ADR 0040.

Wearables consumes the narrow IModuleSessionCoordinator and has no direct or transitive central Infrastructure dependency. The central session coordinator retains a separate advisory lease, one provider callback, durable intermediate saves and final unit-of-work persistence. Transaction retries must never replay provider calls. See ADR 0040 and the runtime-context dependency inventory.

Admin, Dietologist, Meals, MealPlanning, RecentItems, Ai and Identity user-purge adapters
use owner contexts and bind the live coordinated transaction on each invocation.
Admin, Meals, MealPlanning and RecentItems no longer reference central Infrastructure.
Ai telemetry, Identity JWT configuration and Dietologist audit retain existing central dependencies.
Users still owns final deletion and transaction completion.

Products, Recipes and Images purge now also use owner contexts. Products and Recipes lose their central Infrastructure reference; Images retains the generic outbox engine. Images cleanup follows Ai jobs to respect restrictive image FKs. Users resets every registered module tracker after failed attempts so pending deletion messages cannot leak into the next account.

## Explicit atomic command execution

ITransactionalCommand retains save-after-handler semantics. IAtomicCommand opts a
top-level retry-safe handler into one transaction with its coordinated save through
IAtomicCommandExecutor. Meals Create/Repeat use this mode; recognition creation
retains its own serialized transaction and local handler call. Post-commit actions
flush only after commit. See ADR 0048.

Recipes Domain owns the scalar RecipeNutritionPolicy used by application and read
composition. FD0018 rejects write/tracking/SQL capabilities in composed readers;
FD0016 also reviews shared context factories, tracker access and direct ADO methods
in module adapters. These are engineering guardrails, not a database security sandbox.

Shared persistence verifies uncertain PostgreSQL COMMIT outcomes before replay.
CreateMeal/RepeatMeal retain successful typed results in the business transaction;
receipt cleanup and account purge have explicit owners. The outer command clears
failed scope state and owns nested ordinary command persistence. Users account,
preferences and nutrition records have independent concurrency versions. Dashboard
uses a bounded read-only repeatable snapshot. See
[ADR 0052](../../docs/adr/0052-backend-transaction-and-delivery-reliability.md)
for save priorities, failure behavior, migrations and coordinated rollout.
