# Backend Module Map

Users owns separate account, preferences and nutrition records. The shared runtime
also owns AtomicCommandReceipts; Dashboard composes a bounded read-only snapshot.
See [ADR 0052](adr/0052-backend-transaction-and-delivery-reliability.md).

`Shared/FoodDiary.Persistence.PostgreSql` owns provider COMMIT verification used
directly by Persistence.Runtime, Ai.Infrastructure and Outbox.Infrastructure.
It does not enlist independent operations in the shared unit of work. Notification
clients reconcile across process boundaries; MailRelay's PostgreSQL fallback starts
without RabbitMQ. See [ADR 0054](adr/0054-independent-commit-verification-and-notification-reconciliation.md).

Shared persistence runtime is now physically separate from the full migration
model. Composed readers consume an IQueryable-only facade on the same scoped
context. See [ADR 0043](adr/0043-persistence-runtime-assembly-and-read-facade.md).

## Hydration runtime persistence pilot

The pilot's factory ownership is superseded by [ADR 0042](adr/0042-shared-runtime-persistence-session.md):
PersistenceSession creates owner contexts from the narrow shared runtime root.
FoodDiaryDbContext remains the complete model for migrations and composed reads.

Hydration Infrastructure owns HydrationDbContext and its two-entity runtime model.
Repositories receive owned sets from this context. Central IUnitOfWork coordinates
atomic saves with the shared context; central migrations, composed reads and purge
remain explicit bridges. See [ADR 0040](adr/0040-hydration-runtime-context-pilot.md).

## Composed SQL reads

`FoodDiary.ReadModel.Composition` implements the reviewed Admin reporting,
Dashboard meals, Favorites meal-list, Meals product-nutrition/item-display and
Recipes overview and serving nutrition read ports. Hosts register it explicitly. Modules do not reference
it. Module Infrastructure projects have no direct foreign Domain references.
Products owns the batch snapshots used for hydration and separate authorized projections
for shopping lists, ingredient measurements and meal nutrition. RecipeCommunity requests
only recipe access and ownership. Meals requests completed recognition items from Ai.
Writes, transactions and authorization orchestration remain in their existing
owners. The shared DbContext still exposes reviewed cross-module capabilities;
this does not establish independent databases. See [ADR 0038](adr/0038-read-model-composition.md).

## Users and Identity application contracts

Users.Access.Contracts owns ICurrentUserAccessService, CurrentUserAccessResolver and
UserIdParser. Callers that only authorize the acting user reference this project
directly. Users retains the persisted account check and its registration.
Users Contracts exposes preferred language and client goals independently. The full
profile reader stays in Users.Application. Users Application/Abstractions
owns aggregate/repository ports. Identity owns authentication ports.
EmailTemplates.Contracts and AiPromptTemplates.Contracts expose their respective catalogs. Admin owns role-audit reader ports; Billing owns its
Marketing-implemented conversion recorder; Dietologist owns its two parsing helpers.
The former central Application.Abstractions aggregator is retired; generic technical
contracts live in narrow Shared projects. The single-use SSO store contract remains shared. See `docs/ai/contracts-batch-ownership.md`.

## Outbox stream model ownership

Images deletion and Gamification evaluation records/mappings compile in their
existing PersistenceModel projects, sharing only Outbox.Abstractions. Their
processors remain module-owned; DbContext, migrations and generic claiming/retry
remain central. Dead-letter replay keeps a shared transaction/audit coordinator,
with Images/Notifications/Gamification query/preview adapters and a shared email
adapter. See `docs/ai/outbox-replay-stream-boundary.md` and
`docs/ai/module-outbox-persistence.md`.

Use this file when deciding where backend code belongs.

## Primary FoodDiary Backend

| Concern | Project | Put Here | Do Not Put Here |
| --- | --- | --- | --- |
| Food quality scoring | `Modules/Products/FoodQuality` | FoodQualityScore and FoodQualityGrade; Products-owned common formula with only scalar contract dependencies | Aggregates, persistence, providers, copies of the formula |
| Role names | `Modules/Users/Domain.Contracts` | Existing RoleNames constants shared by authorization use cases | Role entities, membership mutation |
| Product identity and units | `Modules/Products/Domain.Contracts` | ProductId, ProductType, MeasurementUnit | Aggregate dependencies and calculations |
| Nutrient health scoring | `Modules/Usda/Domain` | HealthAreaScore, HealthAreaGrade, HealthAreaScores | Reverse Products dependencies |
| Domain model | Owning `Modules/<Feature>/Domain` | Entities, value objects, aggregate behavior, domain events | EF Core, HTTP, external SDKs, central shared domain buckets |
| Application ports/models | Owning module Contracts or Application/Abstractions; narrow Shared technical contracts | Semantic consumer contracts separated from owner repository ports | Foreign aggregates/repositories in public contracts, ASP.NET, EF Core, provider SDKs |
| Application runtime | `Shared/FoodDiary.Application.Runtime` | Mediator pipeline behaviors, transaction boundary, post-commit queue registration | Feature handlers, validators, business services, module aggregation |
| Shared audit adapter | `Shared/FoodDiary.Audit.Infrastructure` | Audit logging and read/write adapters over the shared persistence session; explicit host registration | Module business rules, persistence coordination, migrations |
| Shared email adapter | `Shared/FoodDiary.Email.Infrastructure` | Email outbox enqueue/processing and email replay stream; explicit host registration | Email templates, token protocols, persistence coordination, migrations |
| Use cases | Owning `FoodDiary.Application.<Feature>` project or `Modules/<Feature>/Application` | Commands, queries, handlers, validators, application services | Cross-feature shared buckets, persistence implementation, HTTP request/response DTOs |
| BodyMetrics domain | `Modules/BodyMetrics/Domain` | Weight/waist measurement entries, IDs, and invariants with module-owned folder namespaces and a scalar `UserId` dependency on Users Domain.Contracts; User-owned goal lifecycle belongs to Users Domain | Reverse User measurement navigations, goal lifecycle, application orchestration, EF mappings, transport |
| BodyMetrics application ports | `Modules/BodyMetrics/Application.Abstractions` | Weight/waist write and read-model repository ports, errors, and internal projections; public read capabilities live in Contracts | EF, HTTP transport, provider adapters |
| BodyMetrics use cases | `Modules/BodyMetrics/Application` | Weight/waist commands, queries, handlers, validation and shared read services in FoodDiary.Modules.BodyMetrics.Application | Persistence implementations and HTTP transport |
| BodyMetrics persistence model | `Modules/BodyMetrics/PersistenceModel` | Entry EF configurations and explicit model-builder registration | Central DbContext, migrations, snapshot, and User-owned goal mappings |
| BodyMetrics infrastructure | `Modules/BodyMetrics/Infrastructure` | Entry repositories and complete module registration | HTTP transport, shared database lifecycle, provider adapters |
| Fasting contracts | `Modules/Fasting/Contracts` | Read models and requests, supported fasting telemetry events, recording command and operational job contracts | Repositories, aggregates, handlers, EF, HTTP transport |
| Fasting domain | `Modules/Fasting/Domain` | Fasting aggregates, enums, identifiers, and invariants | Application orchestration, EF mappings, transport |
| Fasting application ports | `Modules/Fasting/Application.Abstractions` | Repository ports and internal persistence projections | Stable cross-module contracts, EF implementations |
| Fasting use cases | `Modules/Fasting/Application` | Fasting commands, queries, handlers, validators, application services and registration | Persistence implementations, HTTP transport, foreign module internals |
| Fasting persistence model | `Modules/Fasting/PersistenceModel` | Fasting EF configurations and the model-builder registration seam | Shared `DbContext`, migrations, repository behavior |
| Fasting infrastructure | `Modules/Fasting/Infrastructure` | Fasting repository implementations and full module registration | HTTP transport, jobs, central migrations |
| Hydration contracts | `Modules/Hydration/Contracts` | Stable hydration read service and projection models used by Dashboard and Weekly Check-In | Repositories, handlers, EF, HTTP transport |
| Hydration domain | `Modules/Hydration/Domain` | `HydrationEntry`, its identifier and invariants with legacy CLR namespaces and a scalar `UserId` dependency on Users Domain.Contracts | Reverse User navigation, application orchestration, EF mappings, transport |
| Hydration application ports | `Modules/Hydration/Application.Abstractions` | Hydration repository ports and persistence projections | Stable cross-module contracts and EF implementations |
| Hydration use cases | `Modules/Hydration/Application` | Hydration commands, queries, handlers, validators, services, and registration | Persistence implementations and HTTP transport |
| Hydration persistence model | `Modules/Hydration/PersistenceModel` | Hydration EF configuration and model-builder registration seam | Shared `DbContext`, migrations, repository behavior |
| Hydration infrastructure | `Modules/Hydration/Infrastructure` | Hydration repository implementation and complete module registration | HTTP transport and central migrations |
| Feature rollouts | [Modules/FeatureRollouts](../Modules/FeatureRollouts) | Tester membership, flag definitions, audience policy, management and current-user HTTP endpoints, persistence and purge locking | Authentication, roles, Premium entitlements, admin UI and central migrations |
| Favorites domain | `Modules/Favorites/Domain` | Favorite meal, product, and recipe aggregates and identifiers with preserved CLR namespaces | Application orchestration, EF mappings, transport |
| Favorites use cases | `Modules/Favorites/Application` | Favorite commands, queries, validators, mappings, read services, and application registration with preserved assembly identity | Persistence implementations and HTTP transport |
| Favorites owner ports | `Modules/Favorites/Application.Abstractions` | Repository ports, persistence projections, errors and consumed source-meal reader | Public consumer read API, application implementations |
| Favorites consumer contracts | `Modules/Favorites/Contracts` | Three semantic read services and their projection models | Aggregate repositories, mutations, EF and HTTP transport |
| Favorites persistence model | `Modules/Favorites/PersistenceModel` | Favorites EF configurations and model-builder registration seam | Shared `DbContext`, migrations, repository behavior |
| Favorites infrastructure | `Modules/Favorites/Infrastructure` | Favorites repositories and complete module registration | HTTP transport and central migrations |
| WeeklyGoals contracts | `Modules/WeeklyGoals/Contracts` | Stable weekly-goal read model and read-service contract | Repositories, handlers, EF, HTTP transport |
| WeeklyGoals domain | `Modules/WeeklyGoals/Domain` | Weekly-goal aggregate, enum, identifier, invariants, and stable CLR namespace/EF identity | Application orchestration, EF mappings, transport, shared `User` ownership |
| WeeklyGoals application ports | `Modules/WeeklyGoals/Application.Abstractions` | Weekly-goal repository and serialized-transaction ports | EF implementations and host concerns |
| WeeklyGoals use cases | `Modules/WeeklyGoals/Application` | Weekly-goal commands, queries, handlers, validation, progress calculation, reminder processing, and application registration | Persistence implementations and HTTP transport |
| WeeklyGoals persistence model | `Modules/WeeklyGoals/PersistenceModel` | WeeklyGoals EF configuration and model-builder registration seam | Shared `DbContext`, migrations, repository behavior |
| WeeklyGoals infrastructure | `Modules/WeeklyGoals/Infrastructure` | WeeklyGoals repository, advisory-lock transaction runner, and complete module registration | HTTP transport, scheduler plumbing, and central migrations |
| Wearables domain | `Modules/Wearables/Domain` | Provider connections, sync entries, enums, IDs, protected-token value object, and stable CLR/EF identity | OAuth transport, EF mappings, provider HTTP calls |
| Wearables application ports | `Modules/Wearables/Application.Abstractions` | Provider client, repository, OAuth state, token protection, transaction, and read-model ports | Provider SDK DTOs, EF, HTTP transport, host configuration |
| Wearables use cases | `Modules/Wearables/Application` | Connection, disconnect, explicit sync, auth URL, daily summary, validation, and legacy application assembly identity | Provider adapters, persistence, HTTP transport |
| Wearables persistence model | `Modules/Wearables/PersistenceModel` | Wearables EF configurations and model-builder registration seam | Shared `DbContext`, migrations, repository behavior |
| Wearables infrastructure | `Modules/Wearables/Infrastructure` | Repositories, token/OAuth protection, transaction runner, and complete module registration | Provider HTTP adapters, HTTP presentation, central migrations |
| WeeklyCheckIn analysis | `Modules/WeeklyCheckIn/{Domain,Application.Abstractions,PersistenceModel,Infrastructure}` | Trial and weekly report identity, reservation, period snapshots, persistence | User consent and subscription ownership, scheduling |
| WeeklyCheckIn use cases | `Modules/WeeklyCheckIn/Application` | Weekly check-in query, summaries, trends, suggestions, user-profile composition, and module registration | Domain entities, persistence, adapters, HTTP transport, or empty wrapper layers |
| TDEE use cases | `Modules/Tdee/Application` | TDEE calculation, insight query/model, user-profile composition, validation, and module registration | Domain entities, persistence, provider adapters, HTTP transport, or empty wrapper layers |
| Export application contracts | `Modules/Export/Application.Abstractions` | Export-specific input limits, diary projection, PDF generator, and report-text provider contracts consumed by adapters and presentation | Export handlers, PDF rendering, HTTP transport, provider networking |
| Export use cases | `Modules/Export/Application` | Diary/cycle export queries, access validation, bounded CSV/file generation, and legacy application assembly identity | Owned domain/persistence, retained files, HTTP transport, PDF/network implementations, background jobs |
| Export PDF adapter | `Modules/Export/Infrastructure` | PDF rendering, localized report text, chart/image composition and bounded SSRF-protected image HTTP client; hosts explicitly compose infrastructure and resources | Shared DbContext/migrations, HTTP controllers, retained files, background jobs |
| Statistics use cases | `Modules/Statistics/Application` | Nutrition statistics queries, summary composition, response models, date normalization, and legacy application assembly identity | Domain entities, persistence, provider adapters, HTTP transport, contracts, or empty wrapper layers |
| Lessons contracts | `Modules/Lessons/Contracts` | Stable lesson administration capabilities and projection models consumed by Admin | Repository ports, aggregates, EF, HTTP transport |
| Lessons domain | `Modules/Lessons/Domain` | `NutritionLesson`, `UserLessonProgress`, `LessonCategoryDefinition`, internal progress ID and invariants with preserved CLR identity | Application orchestration, EF mapping, transport |
| Lessons scalar contracts | `Modules/Lessons/Domain.Contracts` | NutritionLessonId, LessonCategory and LessonDifficulty | Aggregates, repositories and application implementations |
| Lessons application ports | `Modules/Lessons/Application.Abstractions` | Lesson repository ports and internal persistence projections | Stable cross-module contracts and EF implementations |
| Lessons use cases | `Modules/Lessons/Application` | Lesson commands, queries, handlers, validators, services, mappings, and application registration | Persistence implementations and HTTP transport |
| Lessons persistence model | `Modules/Lessons/PersistenceModel` | Lesson EF configurations and model-builder registration seam | Shared `DbContext`, migrations, repository behavior |
| Lessons infrastructure | `Modules/Lessons/Infrastructure` | Lesson repository implementation and complete module registration | HTTP transport and central migrations |
| Daily Advices domain | `Modules/DailyAdvices/Domain` | Aggregate, identifier, invariants, stable CLR/EF identity | Application orchestration, EF mappings, transport |
| Daily Advices application ports | `Modules/DailyAdvices/Application.Abstractions` | Repository port and persistence projection | EF implementation or cross-module aggregate exposure |
| Daily Advices use cases | `Modules/DailyAdvices/Application` | Query, model, selection, application registration | Persistence implementation and HTTP transport |
| Daily Advices persistence model | `Modules/DailyAdvices/PersistenceModel` | EF configuration and model-builder seam | Shared `DbContext`, migrations, repository behavior |
| Daily Advices infrastructure | `Modules/DailyAdvices/Infrastructure` | Repository and complete module registration | HTTP transport and central migrations |
| Content Reports module | `Modules/ContentReports` | Creation, moderation contracts, aggregate, persistence model/adapter, and module tests | Central `DbContext`, migrations, HTTP transport, Admin orchestration |
| OpenFoodFacts module | `Modules/OpenFoodFacts` | Public catalog queries, cached-search contract and lifecycle, provider/cache ports, durable cache entity, persistence/provider adapters, model, and focused tests | Central `DbContext`, migrations, snapshot, and HTTP presentation |
| USDA module | `Modules/Usda` | USDA reference-data entities, catalog use cases, ports/contracts, EF mappings, repository/provider adapters, and focused tests | Product links, shared `DbContext`, migrations, snapshot, and HTTP presentation |
| Images ID contracts | `Modules/Images/Contracts` | Dependency-free `ImageAssetId` with stable CLR namespace | Image aggregate behavior, EF, storage providers |
| Images domain | `Modules/Images/Domain` | `ImageAsset` lifecycle and stable CLR namespace | EF, storage providers, HTTP transport |
| Images application ports | `Modules/Images/Application.Abstractions` | Image access, storage, cleanup, repository and deletion-outbox ports | Provider SDKs, EF implementations, HTTP transport |
| Images use cases | `Modules/Images/Application` | Presign, confirm, delete, resolution, cleanup and legacy application assembly identity | Storage providers, EF, HTTP transport |
| Images persistence model | `Modules/Images/PersistenceModel` | `ImageAsset` EF configuration and model-builder seam | Shared DbContext, migrations, outbox engine |
| Images infrastructure | `Modules/Images/Infrastructure` | Image repository/outbox adapters, S3 storage/options and explicit persistence/provider registration | Shared HTTP/URI/telemetry mechanisms, HTTP transport, migrations |
| Dietologist domain | `Modules/Dietologist/Domain` | Invitations, permissions, recommendations, client tasks, identifiers, enums, and events | Application orchestration, EF, transport |
| Dietologist application ports | `Modules/Dietologist/Application.Abstractions` | Repository ports, persistence projections, attention and dashboard-access capabilities | EF implementations and HTTP transport |
| Dietologist use cases | `Modules/Dietologist/Application` | Commands, queries, policies, models, services, and application registration | Persistence implementations and HTTP transport |
| Dietologist persistence model | `Modules/Dietologist/PersistenceModel` | EF configurations and model-builder seam | Shared `DbContext`, migrations, repository behavior |
| Dietologist infrastructure | `Modules/Dietologist/Infrastructure` | Repositories, attention projection, collaboration audit rules/interceptor, and complete module registration | Generic audit storage, HTTP transport and central migrations |
| Billing domain | `Modules/Billing/Domain` | Subscriptions, payments, webhook inbox events, provider names and payment kinds with preserved CLR/EF identity | Application orchestration, EF mappings, provider SDKs, transport |
| Billing application ports | `Modules/Billing/Application.Abstractions` | Repository, checkout lock, transaction runner, provider gateway and provider-facing models | Billing's Marketing conversion port, EF/provider implementations, HTTP transport |
| Billing use cases | `Modules/Billing/Application` | Billing commands, queries, validators, entitlement, renewal and webhook orchestration with preserved `FoodDiary.Modules.Billing.Application` assembly identity | Persistence, provider adapters, HTTP DTOs |
| Billing persistence model | `Modules/Billing/PersistenceModel` | Billing EF configurations and explicit model-builder registration | Shared `DbContext`, migrations, repository behavior |
| Billing infrastructure | `Modules/Billing/Infrastructure` | Billing repositories, advisory checkout lock, transaction runner and complete module registration | Provider HTTP adapters, HTTP transport, central migrations |
| Marketing application ports | `Modules/Marketing/Application.Abstractions` | Attribution repository ports and persistence projections | Billing's consumer-owned conversion port, EF implementations, HTTP transport |
| Marketing domain | `Modules/Marketing/Domain` | Attribution event, identifier, normalization invariants, and stable CLR/EF identity | Application orchestration, EF mappings, transport |
| Marketing use cases | `Modules/Marketing/Application` | Attribution commands, queries, conversion recording, cleanup and legacy application assembly identity | Persistence implementations, scheduler plumbing, HTTP DTOs |
| Marketing persistence model | `Modules/Marketing/PersistenceModel` | Attribution EF configuration and central model-builder seam | Shared `DbContext`, migrations, repository behavior |
| Marketing infrastructure | `Modules/Marketing/Infrastructure` | Attribution repository adapter and complete module registration | HTTP transport, central migrations, cleanup scheduling |
| Notifications | `Modules/Notifications` | Feed/preferences orchestration, notification/subscription aggregates and IDs, application ports/payloads, explicit EF model, repositories/outbox adapter and web-push provider; legacy Application assembly and CLR namespaces preserved | Users-owned preference storage, central DbContext/migrations/snapshot and multi-stream outbox engine/replay, HTTP/SignalR and JobManager composition roots |
| Users | `Modules/Users` | Complete User Domain, UserId contracts, application, role/goal mappings, tracked UserRepository and separate read adapters, focused tests | Shared application contracts, DbContext/migrations/snapshot and Identity authentication flows/providers |
| Identity | `Modules/Identity` | Authentication, account recovery, sessions, login events, credential workflows and account messages | User aggregate, template catalog, shared authentication and email transport, migrations |
| AiPromptTemplates | [Modules/AiPromptTemplates](../Modules/AiPromptTemplates) | Localized prompts, activation, revisions, variable rules, cached resolution and EF mapping | Provider request execution, preview rendering, quotas, administrative permissions, central migrations |
| EmailTemplates | [Modules/EmailTemplates](../Modules/EmailTemplates) | Localized template content, active lookup, fallback cache, version history, staged edits and EF mapping | Admin HTTP and audit, caller-specific message rendering, outbox and transport, central migrations |
| Persistence/technical implementations | `FoodDiary.Infrastructure` | Full DbContext/migrations/snapshot and cross-module EF mappings; runtime engines live in Shared/FoodDiary.Persistence.Runtime, authentication binding/storage in Shared/FoodDiary.Authentication.Infrastructure | HTTP controllers, host startup, external provider orchestration |
| External adapters | owning module Infrastructure plus `Shared/FoodDiary.Email.MailRelay` and `Shared/FoodDiary.Integrations.Http` | Provider clients/options, MailRelay transport, MailInbox Admin bridge, shared bounded HTTP primitives | EF migrations, core domain workflows, generic provider umbrella composition |
| Shared HTTP/SignalR kernel | `FoodDiary.Presentation.Api` | Base controllers, shared filters, error mapping, version endpoint, hubs and transport primitives | Feature controllers, module request/response DTOs, business logic, infrastructure, host middleware |
| Client telemetry | `Modules/ClientTelemetry/Presentation` | Browser logs endpoint, request validation, sanitized diagnostics, Web Vitals and dispatch of authenticated fasting actions | Rate limiting and exporters in Web.Api, event vocabulary, recording and summaries in Fasting |
| MCP integration | `Modules/McpIntegration/Presentation` | MCP transport, tool permission checks and retry handling in the main API host | OAuth and delegated session ownership in Identity, business commands and data in feature modules |
| Module HTTP transport | `Modules/<Feature>/Presentation` | Feature controllers, HTTP request/response DTOs, mappings and module-owned transport processors | Infrastructure adapters, host middleware, foreign aggregate writes |
| Host/composition | `FoodDiary.Web.Api` | Program, DI wiring, auth, middleware, Swagger, rate limiting, telemetry exporters | Feature controllers, request DTOs, domain rules |
| Operational initialization | `FoodDiary.Initializer` | Migration/status/list orchestration, safe seed/backfill entrypoints | Domain rules, HTTP transport, background scheduler plumbing |
| Jobs | `FoodDiary.JobManager` | Scheduled job host, Hangfire registration, cleanup jobs, fasting notification scheduling, outbox processing plumbing | HTTP presentation, duplicated business logic |
| Telegram | `FoodDiary.Telegram.Bot` | Telegram transport, parsing, worker loop | Direct dependencies on core backend projects |

## MailRelay

| Project | Responsibility |
| --- | --- |
| `FoodDiary.MailRelay.Domain` | Relay domain concepts and rules. |
| `FoodDiary.MailRelay.Application` | Relay use cases, application models, abstractions. |
| `FoodDiary.MailRelay.Infrastructure` | PostgreSQL queue/outbox/inbox, RabbitMQ, SMTP/direct-to-MX, DNS, DKIM, workers, options. |
| `FoodDiary.MailRelay.Presentation` | HTTP controllers, API-key authorization, request/response/mapping. |
| `FoodDiary.MailRelay.WebApi` | Host, configuration, health checks, runtime wiring. |
| `FoodDiary.MailRelay.Client` | Typed service-to-service client and DTOs. |
| `FoodDiary.MailRelay.Initializer` | Operational database initialization. |

MailRelay placement rules:
- Runtime/provider options belong in infrastructure `Options/`, except `MailRelayOptions` in application and `MailRelayClientOptions` in client.
- WebApi is host-only; endpoint controllers and HTTP DTOs belong in presentation.
- Package references are layer-specific and guarded by architecture tests.

## MailInbox

| Project | Responsibility |
| --- | --- |
| `FoodDiary.MailInbox.Domain` | Inbound mail domain concepts and rules. |
| `FoodDiary.MailInbox.Application` | Inbound mail use cases, application models, abstractions. |
| `FoodDiary.MailInbox.Infrastructure` | PostgreSQL storage, SMTP listener, MIME parsing, hosted services, options. |
| `FoodDiary.MailInbox.Presentation` | HTTP controllers, request/response/mapping. |
| `FoodDiary.MailInbox.WebApi` | Host, configuration, health checks, runtime wiring. |
| `FoodDiary.MailInbox.Client` | Typed service-to-service client and DTOs. |
| `FoodDiary.MailInbox.Initializer` | Operational database initialization. |

MailInbox placement rules:
- SMTP/runtime options belong in infrastructure `Options/`, client options in client, and HTTP presentation options in presentation.
- WebApi is host-only; endpoint controllers and HTTP DTOs belong in presentation.
- Package references are layer-specific and guarded by architecture tests.

## Placement Checklist

Before adding a file:
- Is it domain invariant/behavior? Put it in domain.
- Is it a use case or business workflow? Put it in application.
- Is it an interface/model needed by adapters? Put it in application abstractions near the feature.
- Is it EF/provider/worker implementation? Put it in infrastructure or integrations.
- Is it HTTP transport shape or mapping? Put it in presentation.
- Is it startup/DI/middleware/configuration? Put it in the host.
- Is it service-to-service MailRelay/MailInbox access from core FoodDiary? Put the adapter beside its semantic owner (Admin for MailInbox, shared Email transport for MailRelay) and use only the approved client package.
- Is it reusable UI? Put it in the frontend UI kit.
- Is it feature UI? Put it in the frontend feature folder.

If the answer is "shared", first ask whether it is truly cross-feature. Many things belong in a feature-specific `Common/`, `Models/`, `api/`, or `lib/` folder instead of a global bucket.

For backend repository contracts:
- Projection/counter/summary reads belong on `*ReadModelRepository`.
- Existence-only checks belong on a narrow `*LookupRepository`.
- Aggregate mutation paths should use `*WriteRepository`; add aggregate `*ReadRepository` only when the workflow needs domain aggregates.
- Avoid injecting full composite `*Repository` contracts into application code when a narrower contract exists.

Backend structure guardrails now enforce the high-level placement rules. In particular:
- application feature code belongs in feature purpose folders, not new flat folders;
- presentation controllers should depend only on presentation-safe collaborators;
- executable hosts keep only `Program.cs` in the project root;
- JobManager remains a scheduler/worker host: it dispatches owner Contracts requests through ISender, while application handlers own use cases. Do not implement persistence, request handlers, mediator pipelines, or HTTP workflows in the host.

## MealPlanning physical ownership

`Modules/MealPlanning` groups two distinct aggregate areas, MealPlans and
ShoppingLists. Application retains its legacy assembly and CLR namespaces;
Application/Abstractions contains both areas' ports, read models and errors.
Domain contains the MealPlan and ShoppingList aggregate graphs, their IDs,
ShoppingList domain events and source enum with stable CLR namespaces.
Infrastructure contains both repositories and complete module DI; its Model
project contains all six EF mappings, explicitly applied by the central context.

The ShoppingList-to-User relationship is one-way: ShoppingList retains scalar
`UserId`, and neither domain retains a foreign CLR navigation. Its EF mapping uses
`HasOne<User>().WithMany()` with the same
foreign key and cascade behavior. The module Domain references the existing Users,
Products, Recipes and Meals owners plus shared Primitives through its declared
project references. Source provenance IDs are not foreign keys. Shared DbContext,
historical migrations/snapshot and Presentation controllers remain central;
User cleanup orchestration belongs to Modules/Users/Infrastructure. No empty Contracts layer is created:
IShoppingListCreationService is the existing internal aggregate boundary.

Module tests live under `Modules/MealPlanning/tests`; central projects retain mixed
domain, repository, HTTP and host integration tests.

Exercises ownership: `Modules/Exercises/Application` owns slices and read-service implementation; `Application/Abstractions` owns repository ports/projections/errors; `Contracts` owns IExerciseEntryReadService and ExerciseEntryModel; `Domain` owns ExerciseEntry/ExerciseEntryId/ExerciseType; `Infrastructure/Model` owns explicit EF mapping; `Infrastructure` owns repository and complete DI. Focused Application/Domain tests live under `Modules/Exercises/tests`. Shared DbContext/migrations and HTTP/host/cross-module tests remain central.

## RecipeCommunity logical module

`Modules/RecipeCommunity` owns Application (RecipeComments/RecipeLikes), Application/Abstractions, Domain, Infrastructure and Infrastructure/Model. Legacy application assembly and CLR namespaces remain stable. RecipeCommunity entities and IDs remain separate from Users and Recipes Domain owners through scalar UserId/RecipeId links. Shared context/migrations, HTTP and ContentReports reportability projection remain with their owners; no extra Contracts or provider layer. See `docs/ai/recipecommunity-ownership-inventory.md` for sources and compatibility seams.

## Ai physical ownership

Ai owns provider execution, workbench scenarios and previews, recognition jobs, consent checks and the usage ledger. It resolves active text through `ResolveAiPromptQuery`. The administrative editor combines one uncached projection of supported keys and locales with the provider response format. Catalog edits, conflict detection and persistence belong to AiPromptTemplates. The three hosts compose both modules. See [AI ownership](ai/ai-ownership-inventory.md).

The `Application/RecipeImport` area groups text and video import commands.
`Application.Abstractions/RecipeImport` owns the source ports and `RecipeSourceUrlPolicy`.
A link supplied with recipe text is attribution only. Download targets and redirects
use the download rules. DNS, connection checks and media limits stay in Infrastructure.

## Weekly nutrition analysis

`WeeklyNutritionAnalysis:EnabledFromUtc` is the rollout instant, expressed as an ISO 8601 timestamp with an offset.
Leave it unset to keep scheduling and processing disabled. Preserve the original instant when re-enabling
the feature. The registry only considers periods ending after rollout, including trials already in progress.
Registering the persistence adapter does not start a job or send data to a provider.

A versioned weekly choice is separate from ordinary AI consent. Users captures access evidence in the
transaction that changes a grant, trial, role or time zone, including direct SQL writes by billing.
The trial start in this evidence identifies the original trial even if no worker ran before it expired.
`WeeklyAnalysisRegistry.ReserveAsync` materializes the right on reconciliation. Pass a null Monday for
trial-only enrollment. Use a fresh scope per reservation. WeeklyCheckIn stores one report per trial or
local Monday. A paid week sharing four whole local days links to the trial and cannot run separately.

For a closed reservation, call `WeeklyAnalysisPreparation.PrepareAsync` in its own scope. It checks the
original consent before reading and again under the owner lock before saving. Meals and historical daily
goals share one repeatable read. Each period allows 100 meals and 400 source items, with names up to
100 characters and units up to 32. Oversized current data or input over 32 KiB stops generation with
`input_limit`. An oversized optional comparison is omitted in full. Ai also counts the complete provider request before generation.
See [weekly AI ownership and budget](ai/ai-ownership-inventory.md#weekly-nutrition-analysis).

A comparison requires a full local day, two different logged times, a known nutrient and a positive
goal for that date. Four comparable dates support a metric and six support full coverage for that metric.
The product tolerances are 10% for calories and protein, 15% for fat and carbs, and 20% for fiber.
Weekly comparisons use at least four matching weekdays and differences from each day's own goal.
Trial reports skip the previous week. Food repetition can support a limited review across four or more
logged dates even with sparse goal coverage. Check `PreparedAnalysis.Input` before generation. Empty
and insufficient diaries have no input and their coverage level distinguishes the two cases.

Reports retain display facts, cutoff and a version of the dated input. The detailed diary stays in
memory during preparation. `HasChangedAsync` lets the owner check for later edits without changing the
report. A retry can reuse an unchanged input with its original cutoff. A changed input cannot replace
the saved version.

Withdrawal or account closure cancels pending work in the same database transaction. Hard account
deletion cascades to coverage evidence and reports. Subscription expiry alone does not delete reports.
Before pilot, agree on retention and export of results and coverage, deletion after withdrawal of health
consent, and queue cleanup with Users and Export. WeeklyCheckIn checks the original grant before token
counting, before generation and before accepting output. It rechecks the account and consent under
lock when publishing. See [ADR 0069](adr/0069-weekly-ai-nutrition-analysis.md).

### Weekly analysis rollout and recovery

Both JobManager and Web.Api bind the same `WeeklyNutritionAnalysis` section at startup. Apply the
same configuration and restart all affected instances, including push workers. Keep the original
rollout instant. A rolling restart can leave requests in flight until the old workers drain.

| Setting | Effect |
| --- | --- |
| `EnabledFromUtc` | Original UTC deployment instant. Null disables the feature. |
| `PilotFromUtc` | Deployment-only map from canonical UUID strings to first admission instants in UTC. Empty admits nobody to the pilot. Preserve original dates across pauses. |
| `AllEligibleUsers` and `AllEligibleFromUtc` | Both the flag and the public start instant are required. Retain earlier pilot entries for recovery. A closed period must end strictly after admission. Existing claims and deliveries also require active membership. History remains owner-only. |
| `SchedulerEnabled` | Discover periods and reserve eligible rights every five minutes. No provider calls in this job. |
| `ProcessingEnabled` | Claim and recover every minute. A disabled processor cannot start new weekly token counts or generations. |
| `NotificationEnabled` | Stage due notices every five minutes. Disabled or out-of-pilot weekly pushes are deferred for 15 minutes and checked again on each device. Other notification types continue. |

1. Apply the consent, rights and push preference migrations in order. Deploy compatible readers
   with all switches off. Check that an existing account has no weekly consent or push opt-in.
2. Configure the timestamp and consenting test accounts. Enable only the scheduler. Compare
   the reserved trial periods, local weekly closes, linked reports and 06:00–09:00 slots with
   the expected cohort. Confirm zero weekly provider calls. Inspect pending work before widening
   the cohort. Recovery starts at the later of deployment and individual admission.
3. Enable processing for the pilot and inspect AI Monitoring. Enable notifications after verifying
   completed reports. Confirm one feed item per report, opt-in push only, and no duplicate on replay.
   Review the [pilot checklist](plans/weekly-nutrition-ai-analysis-plan.md#этап-8-проверки-и-выпуск)
   before widening. Review queued notices before restoring a removed pilot member.
4. To pause, disable processing for provider incidents, notifications for delivery incidents and
   scheduling to stop new reservations. For a full pause disable all three. Keep the database,
   consent history, reservations, delivery progress and quota ledger intact. Never run Down against
   live reports to pause the feature.
5. Before resuming, compare attempt and dispatch state with the quota ledger. Allow lease recovery
   for attempts before dispatch or with confirmed release. Investigate ambiguous charges against
   provider records. Do not clear reservations, change attempt counters or replay a batch manually.
   Restore a small cohort first. Check queue age, duplicate notices, provider usage and 429s before
   expanding. Review uncertain external effects individually.

Each five-minute scan covers trials, the two latest weekly closes and a rotating
pair of historical weeks. A skipped slot recurs. A user with more than 128 changes
in the requested window raises `coverage_limit` without blocking other accounts.
The owner can download the displayed report as JSON. `DELETE /api/v1/weekly-check-in/analyses/{reportId}`
erases saved facts, report, input fingerprint and pending delivery. A cancelled
period key prevents regeneration. Generic notification links then return 404.
Before enabling processing, verify the active English template matches `weekly-v2`.
A circuit breaker refusal uses the normal retry delay after quota release. A diary
edit on retry terminates the run as `input_changed` without a new generation.

## Dashboard logical extraction

Dashboard owns Application, Application.Abstractions, Contracts and HTTP presentation
projects, with no Domain, PersistenceModel or Infrastructure project.
AddDashboardModule registers the scoped statistics adapter over Meals contracts;
host AddReadModelComposition supplies the only body and meal readers. Meals and
Dashboard project meal totals, quality and recognized items through MealModelFactory
in Meals.Service.Contracts. Statistics and WeeklyCheckIn dispatch
ReadMealNutritionStatisticsQuery from Meals for bucketed reports. Diary statistics
dispatches ReadMealNutritionByDayQuery and ReadHydrationByDayQuery once each
over the same ordered, half-open local day intervals in one read snapshot. Dashboard bucket DTOs
remain local to the snapshot contract. Cross-module EF projection tests live in
Platform Infrastructure.Tests; snapshot application tests stay with Dashboard.
Preserve scoped identity, filtering, ordering and the single weekly read for one-day
snapshots. See ADR 0049.

The existing `POST /api/v{version}/dashboard/test-email` route retains its current-user,
rate limit and idempotency policies in Dashboard Presentation. It dispatches
`SendTestEmailCommand` from Notifications Contracts. Notifications reads the recipient
and language from Users and sends the test message immediately. Identity handles
account email. Dashboard data queries no longer request email or language.

Statistics and the MCP diary tool read the account ID and time zone through
`IUserCalendarProfileReadService`. Statistics then requests the current water goal
and calorie targets for the selected local dates through `IUserDiaryGoalsReadService`
in the same read snapshot. Users resolves historical targets and weekday schedules.

The USDA daily micronutrient query reads meal items through its own
`IUsdaMealNutritionReadService`. The host registers the SQL implementation in
`AddReadModelComposition`. Meals requires no USDA reference.

## Recipes physical ownership

Recipes use cases, ports, read contracts, persistence model and adapters live under `Modules/Recipes`. Recipe/Steps/Ingredients and value objects/events live in Recipes Domain; recipe IDs live in Recipes Domain.Contracts. Removed inverse CLR navigations remain absent. Shared context/migrations/snapshot and cross-module tests stay central. Hosts compose AddRecipesModule; JobManager uses AddRecipesPersistence without adding application handlers. See `docs/ai/recipes-ownership-inventory.md`; this is not full Domain/database isolation.

## Admin physical ownership

`Modules/Admin/Application/AdminOperations` groups preparation, confirmation,
status queries and cleanup for operation drafts and temporary QA accounts.
Policies handle target validation, snapshot comparisons and expiry. The public
request types stay in Admin Contracts. MCP transport remains in McpIntegration.

Role-audit reads and both scoped aliases are owned by Admin Infrastructure;
Users still owns the underlying role-audit entities and mappings. See
`docs/ai/admin-role-audit-persistence.md` for the bounded follow-up.

Admin owns application slices, billing-report/impersonation/mail-reader ports,
AdminImpersonationSession Domain, its explicit EF model and reporting/session
adapters under Modules/Admin. Legacy application assembly and CLR namespaces
remain stable; compatibility requires coordinated host rebuilds. EmailTemplates owns the template catalog.
Users owns role audit and user capabilities despite
legacy Admin namespaces. Shared context/migrations and SSO storage remain central;
JWT and ordinary SSO protocol implementations belong to Identity. HTTP authorization,
structured audit and MailInbox client bridge retain their established owners.
Hosts call AddAdminModule; JobManager adds only AddAdminPersistence. See
docs/ai/admin-ownership-inventory.md for current source evidence and test ownership.

## Identity Telegram replay persistence

Identity additionally owns Telegram replay persistence: the scoped guard lives
in its Infrastructure and the technical consumed-assertion record/configuration
in its PersistenceModel. Shared DbContext/migrations and unchanged auth callers
remain with existing owners; see `docs/ai/identity-telegram-replay-persistence.md`.

## Admin, client dashboards and achievements

- Admin account detail uses IAdminUserDetailReader for a bounded snapshot of the
  account, calendar, latest weight, Premium access and diary activity. The Users
  administrative repository retains detached projections for owner queries.
- Admin user pages use `IAdminUserPageReader` in `FoodDiary.ReadModel.Composition/Admin`.
  Users supplies the account filter, order and projection. Billing owns subscription
  eligibility. The count, ordered page and Premium details share one read snapshot.
  The MCP feedback shortlist also excludes QA accounts and previous recipients
  before limiting results. Exact email lookup reports these states separately.
- Dietologist translates a current invitation into `DietologistDashboardAccess`.
  Dashboard loads the allowed sections and projects explicitly shared fields.
  After the snapshot closes, Dietologist rechecks the relationship and permissions.
  A replacement invitation or reduced access blocks release. Successful reads
  require a persisted access audit.
- `Modules/Dietologist/Application/AttentionSignals` owns signal calculation,
  commands and state interpretation. `AttentionSignalAudit` preserves the existing
  audit actions and snooze timestamps and indexes the latest states by signal ID.
- Gamification reads one profile for the overview. `AchievementMetricCollector`
  uses the profile calendar for badge progress and reconciliation. Weekly statistics
  and displayed streaks use the requested calendar.

## Dietologist recommendation templates

`Modules/Dietologist/Application/RecommendationTemplates` groups template
creation, edits, archival, search and mapping. Keep `RecommendationTemplateModel`
in the existing application models namespace. Creation receipts store the
response type name and check it again when replaying a request.

## Products physical ownership

After the caller passes the access check, each product list handler reads its
response under one bounded `IReadSnapshotExecutor` scope. The page count,
products and favorite flags use the same committed state. The overview also
includes recent usage and the favorites preview in that scope. The standalone
recent list resolves its usage rows and visible products in one snapshot.

Products owns Product, ProductId contracts, product-only value objects, use cases,
ports, persistence adapters, EF model and focused tests under `Modules/Products`.
User/Product and Product/MealItem are unidirectional EF relationships; shared
context/migrations and composition lock remain central. Hosts explicitly
compose AddProductsModule; JobManager adds AddProductsPersistence without new
handlers. See `docs/ai/products-ownership-inventory.md` for the boundary and
coordinated-rebuild compatibility promise.

## Meals physical ownership

Meals owns Meal, MealItem, MealAiSession, MealAiItem, their IDs, meal-only states,
nutrition event and AI item/session enums under `Modules/Meals/Domain`, with stable
CLR namespaces. User has no inverse Meals collection; Meal.User remains a one-way
relationship with the same required FK and cascade. Shared User/UserId, enums,
DbContext, migrations and snapshot remain with their existing owners. Product,
Recipe and Image links remain ID-based with unchanged batch snapshot fallbacks.
No extra Domain.Contracts project is needed by the current acyclic graph.
See `docs/ai/meals-ownership-inventory.md` for source evidence and remaining seams.

## Identity authentication adapters

JWT generation and password-hash implementations belong to Identity Infrastructure;
all three hosts explicitly call `AddIdentityAuthenticationInfrastructure`. Users
retains credential operations/state, and JwtOptions/API validation keep their owners.
See `docs/ai/identity-authentication-adapters.md` for the retained shared Email queue.
The same registration owns ordinary Admin SSO; shared code storage, API Redis
selection and Admin impersonation remain outside Identity's protocol adapter.
See `docs/ai/identity-sso-ownership.md` for the tested boundary.

## Provider adapter ownership

OpenAI, Fitbit, USDA and OpenFoodFacts provider implementations/options now live
in their owners' Infrastructure/Providers folders. API and JobManager explicitly
compose provider registrations; shared HTTP bounds, URI validation and telemetry
stay in Integrations. See docs/ai/provider-adapter-ownership.md. Initializer does
not gain external provider configuration.

## RecentItems physical ownership

RecentItems aggregate/ID/enum, narrow usage abstractions, repository, post-commit recorder and EF model live under `Modules/RecentItems`; focused tests are nested there. Central User/UserId, DbContext, migrations/snapshot, post-commit queue/UoW and Users cleanup orchestration remain compatibility seams. Products, Recipes and Meals consume narrow module abstractions, and hosts compose `AddRecentItemsModule`. See `docs/ai/recent-items-ownership-inventory.md`.

## Users Domain ownership

Users owns the complete User aggregate, all credential/security partials, roles,
role audit and weight/waist goals under `Modules/Users/Domain`. `UserId` lives in
`Modules/Users/Domain.Contracts`, depending only on shared primitives. Consumers
reference the exact owner; shared guards and generic values belong to
`FoodDiary.Domain.Primitives`; module-specific values stay with their owner. Users
Infrastructure owns UserRepository; authentication flows/providers, shared DbContext,
migrations and snapshot retain their existing owners. CLR namespaces,
security behavior and EF/HTTP contracts are unchanged. See
`docs/ai/users-domain-extraction.md` for residual seams and verification evidence.

## Contract and aggregate isolation

ADR 0031 completes the contract-cycle and foreign-navigation follow-up to ADR 0030.
The combined Application/service-contract graph is acyclic. Foreign domain links are
scalar IDs; immutable snapshots and no-tracking joins supply display/nutrition data.
Meals owns nutrition aggregation. FD0015/FD0016 enforce module EF ownership and exact
reviewed technical escapes during compilation. The database, FK behavior and public
API remain shared/compatible. See `docs/adr/0031-acyclic-contracts-and-scalar-aggregate-links.md`.

Retry and image-reference boundaries follow [ADR 0032](adr/0032-retry-isolation-and-image-reference-integrity.md): fresh attempt state, isolated orphan cleanup, restrictive image FKs and immutable Images service contracts.

See [ADR 0033](adr/0033-retry-safe-outbox-and-consumer-contracts.md) for retry-safe Wearables/replay, outbox claim-owner fencing and the narrow cross-module consumer APIs.

## BugTriage

Independent bug-report processing service under `Services/BugTriage/`. Application owns report lifecycle and ports; Infrastructure owns PostgreSQL, the MailInbox.Client adapter and polling; Presentation owns the processor API; WebApi is composition-only. No primary module references it. See `docs/backend/BUG_TRIAGE.md`.

Admin scalar boundaries: Billing, ContentReports and Gamification expose narrow
Domain.Contracts for shared constants/enums; see [ownership details](ai/admin-scalar-boundaries.md).

Application aggregate boundaries: all module Application projects use narrow foreign
contracts instead of foreign Domain projects. Cycles public enums belong to
Cycles.Domain.Contracts; see [details](ai/application-domain-boundaries.md).

## Reusable HTTP responses

ADR 0039 separates reused wire DTOs into owner `Presentation.Contracts` and pure response transformations into `Presentation.Mappings`. BodyMetrics, Cycles, Dashboard, Fasting, Favorites, Hydration, Meals, Notifications, Tdee and Users own both layers. Existing Dietologist DTO contracts remain. There are no foreign controller-bearing Presentation references; controllers and request mappings stay in Presentation. Dashboard public snapshot models and its client-dashboard query live in Dashboard.Contracts.

## Narrow consumer capabilities

EmailTemplates.Contracts owns email catalog requests and content projections.
Billing resolves and renders the cancellation message inside its existing serialized
workflow. Enqueue and the handled marker share one transaction. Identity retains
account messages. Identity.Contracts owns login-event APIs and the
impersonation-only token issuer. BodyMetrics.Contracts owns weight/waist read
services and immutable results. Products/Recipes/Cycles error factories live in
existing Contracts; image cleanup and ownership capabilities live in existing
Images.Service.Contracts. Internal repository/provider ports remain in owner
Abstractions. See [the boundary extraction](ai/remaining-consumer-boundaries.md).

BodyMetrics is the second module with an owned runtime context (ADR 0040). Weight and waist repositories use only its owned sets; Users retains goals. Shared UoW coordinates central, Hydration and BodyMetrics contexts; central migration/read/purge mappings remain.

BodyMetrics is the second module with an owned runtime context (ADR 0040). Weight and waist repositories use only its owned sets; Users retains goals. Shared UoW coordinates central, Hydration and BodyMetrics contexts; central migration/read/purge mappings remain.

Exercises extends the owned runtime contexts to three modules (ADR 0040), sharing the same scoped connection and UoW. Central migration/read/purge mappings remain.

Cycles is the fourth runtime-context owner (ADR 0040). Its profile and seven child mappings share the existing UoW; central migration/read/purge bridges remain unchanged.

Fasting also owns its five-entity runtime `FastingDbContext`; narrow repository sets
participate in the shared unit of work. Standalone telemetry bulk cleanup and
central migration ownership are retained (ADR 0040).

RecipeCommunity (two entities) and MealPlanning (six entities) also own runtime
write contexts. MealPlanning delegates composed recipe/product reads through its port to
ReadModel.Composition; user purge and migrations remain central. See ADR 0040.

Lessons owns `NutritionLesson`, `UserLessonProgress` and `LessonCategoryDefinition`
in its runtime `LessonsDbContext`. Each `(Locale, Category)` pair has its own label,
icon and color. The repository keeps publication filters, locale selection and
completion counts together. Shared unit-of-work saving, central migrations and
User cascade relationships remain unchanged (ADR 0040).

DailyAdvices owns a single-entity runtime context for its no-tracking advice
projections. Initializer seeding and historical migrations remain central;
locale normalization and result ordering are unchanged (ADR 0040).

Marketing owns a single-entity runtime context and injects only its attribution
DbSet into repositories. Shared saves retain event/conversion uniqueness; the
existing retention job still executes immediate bounded deletion batches.
Central migrations and reporting behavior are unchanged (ADR 0040).

OpenFoodFacts owns its cache runtime context. Immediate SQL upsert and cache reads
synchronize with the live shared transaction supplied by registration, including
transactions opened after repository resolution. Central migrations remain;
provider calls, ranking and cache counter semantics are unchanged (ADR 0040).

USDA owns a five-entity runtime read context. Its repository receives only owned
sets for food, nutrient links, portions and reference values; nutrient navigation
stays within the model. Central import and migrations remain (ADR 0040).

ContentReports owns a single-entity runtime context and report writes. The host
composition implements its existing read-model and target-read ports, preserving
visibility predicates, SQL paging and bounded title/comment excerpts. No module
references the composition implementation; central migrations remain (ADR 0040).

Admin runtime persistence uses AdminDbContext for sessions and acknowledgement receipts; composed reads and transactional user purge retain the shared context (ADR 0040).

Exercises, Export, Fasting and Favorites use canonical `FoodDiary.Modules.<Module>.<Layer>` project identities and folder namespaces. Their application ports and persistence models are sibling projects. Exercises/Fasting/Favorites inbound read operations use owner Contracts requests; Fasting jobs do likewise while preserving independent persistence boundaries. Favorites retains outbound source ports. Export diary composition and Fasting telemetry summary live in their existing query handlers.
