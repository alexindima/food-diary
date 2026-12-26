# Backend module ownership

## Users and Identity application contracts

Users Contracts owns semantic capabilities/models/errors; Users Application/Abstractions
owns aggregate/repository ports. Identity owns authentication ports.
EmailTemplates.Contracts exposes the template catalog. Admin owns role-audit reader ports; Billing owns its
Marketing-implemented conversion recorder; Dietologist owns its two parsing helpers.
The former central Application.Abstractions aggregator is retired. Generic and technical
contracts live in narrow Shared projects; feature contracts remain with their owners.
Consumers reference the actual contract owner directly. CurrentUserAccessResolver and the shared single-use
SSO store contract retain their narrow shared owners. See `docs/ai/contracts-batch-ownership.md` and
`docs/ai/direct-contract-dependencies.md` for the explicit consumer-reference inventory.

## Outbox stream records

Images and Gamification own their stream-specific records and EF mappings in
their existing PersistenceModel projects. Shared Outbox.Abstractions carries only
the lifecycle contract; the common engine/claimer/replay and migration boundary
remain central. Replay query/preview adapters now belong to Images, Notifications
and Gamification through an extension port in existing Infrastructure; email
remains shared and non-replayable. The coordinator alone saves/commits replay plus
audit. See `docs/ai/outbox-replay-stream-boundary.md` and
`docs/ai/module-outbox-persistence.md`.

## Purpose

This document defines business-module ownership inside the primary FoodDiary modular monolith. Project/layer boundaries remain defined by `docs/ARCHITECTURE.md`; this document adds the vertical business boundaries inside those layers.

The rules are intentionally evolutionary:

- one deployment unit and one primary PostgreSQL database remain valid;
- a module owns behavior and writes to its data even when tables share a `DbContext`;
- cross-module reads use an explicit read service/model contract;
- cross-module writes use the owning module's command/service contract or an event;
- another module must not inject the owner's repositories merely because they are available through DI;
- new assemblies, schemas or network calls are not required to establish ownership.

## Interaction types

| Interaction | Use when | Constraint |
| --- | --- | --- |
| Module command/service | The caller needs an immediate action | Contract is owned by the called module; caller must not mutate its repositories directly |
| Module query/read service | The caller needs current data | Return a stable projection, not another module's aggregate |
| Domain event | A reaction must add state in the same transaction | Handler must not perform external I/O |
| Integration event/outbox | Another process must observe committed state reliably | Delivery is at-least-once; consumer must be idempotent |
| Composed read model | A screen/report combines several modules | Composition belongs to a dedicated read path and does not transfer write ownership |

## Governed ownership map

The canonical ownership inventory and cross-layer mappings live in `docs/architecture/backend-modules.json`. Use that manifest's inventory fields for the current module totals and physical isolation status. The executable module API graph remains in `docs/architecture/module-dependencies.json`; architecture tests derive direct `FoodDiary.Application.<Module>` dependencies with Roslyn syntax traversal and require an exact manifest match. Every new in-process Module API dependency is therefore an explicit architecture decision; unknown modules, self-edges and unacknowledged strongly connected components fail the build.

Generated Wiki pages must keep business-module dependencies, abstraction-contract dependencies, project/host consumers and runtime composition evidence separate. An empty observed edge set is not proof of isolation; enforceability is declared per module in the ownership manifest.

The Application module graph is now acyclic and `knownCycles` is empty. Consumer-owned profile ports removed FavoriteMeals, Dietologist, Notifications and the Dashboard/health-tracking chain from the original strongly connected component. Architecture tests reject any newly introduced cycle.

This map covers the governed business owners and composed read modules in the primary backend. New areas must be classified before they introduce persistence or cross-module dependencies; absence from the table never grants shared write ownership.

| Module | Owns aggregates/data | Public application surface | Approved collaborators |
| --- | --- | --- | --- |
| Users | user profile/lifecycle, credentials stored on User, roles and role audit | narrow profile, authentication, administration, notification and billing capabilities; current-user access; role membership | Images, Notifications/Profile composition, Dietologist relationship projection |
| Identity | login/register/restore workflows, refresh sessions and login events | authentication commands, token/session lifecycle and account emails | Users, EmailTemplates and shared email delivery |
| EmailTemplates | localized email templates and revision history | exact or fallback lookup, paged listing, history and staged upserts | Users language code, shared persistence runtime |
| Meal Diary | `Meal`, meal items, AI sessions and meal mutations | meal commands, `IMealReadService`, specialized activity/nutrition/export projections | Products and Recipes nutrition snapshots, completed Ai recognition, Users, Images, FavoriteMeals, RecentItems, Nutrition |
| RecentItems | recent product/recipe usage ordering | `IRecentItemUsageReadService`, `IRecentItemUsageRecorder` | Products and Recipes consume usage ordering; Meal Diary records usage |
| Products | products and product overview/search projections | product commands, shopping, measurement and nutrition readers, `IProductOverviewReadService` | Users, Images, FavoriteProducts, RecentItems, external food sources |
| Recipes | recipes, ingredients, steps and recipe overview/search projections | recipe commands, `IRecipeNutritionReadService`, `IRecipeAccessService`, `IRecipeOverviewReadService`, `IRecipeNutritionWriter` | Products lookup API, Users, Images, FavoriteRecipes, RecentItems, Nutrition |
| Fasting | fasting plans, occurrences, check-ins, legacy fasting sessions, fasting telemetry | Fasting commands/queries, `IFastingReadService`, analytics and notification scheduling | Users access contract, Notifications contracts; Dashboard is an approved read-only consumer |
| Notifications | notifications, preferences, web-push subscriptions and notification web-push outbox | `INotificationWriter`, notification feed/preferences commands and queries, delivery scheduling contracts | Users access contracts, Resources |
| Billing | subscriptions and billing transaction state | checkout, portal, webhook and entitlement operations | Users identity, billing provider adapter |
| Images | image asset lifecycle and object-deletion outbox | presign, confirm, delete and cleanup operations | Object storage adapter |
| Favorites | user-to-product, user-to-recipe and user-to-meal favorites | favorite commands and read services grouped in `FoodDiary.Application.Favorites` | Products/Recipes lookup APIs, Meal Diary source-read API, Users access |
| Dietologist Relationships | invitations, permissions and recommendations | relationship/recommendation commands and read services | Users directory/roles, Notifications writer/refresh, Email |
| RecipeCommunity | recipe comments and likes | comment commands/read service and like set-state/status grouped in `Modules/RecipeCommunity/Application` | Recipes access API, Users, Notifications writer |
| Body Metrics | `WeightEntry` and `WaistEntry` measurements plus their IDs and invariants under `Modules/BodyMetrics/Domain`; legacy CLR namespaces and forward User navigation remain, while inverse User measurement collections are intentionally absent | measurement commands and read capabilities under `Modules/BodyMetrics/Application`; repository ports in Application/Abstractions and persistence under Infrastructure | User/UserId compatibility and goal lifecycle remain central; Dashboard, Statistics, Weekly Check-In and TDEE are read-only projection consumers; central Dashboard, Users and cleanup projections retain their approved seams |
| Hydration | `HydrationEntry`, its ID/invariants, and hydration totals; domain types live in `Modules/Hydration/Domain` with stable CLR names and no inverse User collection | hydration commands and goal capability in `Modules/Hydration/Application`; stable `IHydrationEntryReadService` in Contracts | Central `User`/`UserId` one-way compatibility types; Dashboard and Weekly Check-In as read-only projection consumers |
| WeeklyGoals | `WeeklyGoal`, `WeeklyGoalId`, and `WeeklyGoalType` in `Modules/WeeklyGoals/Domain`; legacy CLR namespaces and EF identity remain stable, with a one-way dependency on central `UserId` | commands, queries, progress calculation, reminder processing, ports, contracts, domain, and persistence under `Modules/WeeklyGoals` | Meals through `IMealActivityReadService`; Notifications and shared unit of work through central application contracts; JobManager as scheduler adapter |
| TDEE | adaptive energy-expenditure calculation and insight composition; no owned aggregate or persistence adapter | `GetTdeeInsightQuery`, insight models, calculation/profile services, validation, and registration under `Modules/Tdee/Application` | Users, Body Metrics, Exercises, and Dashboard statistics through read-only application contracts; Dashboard and Presentation consume the existing mediator query/model surface |
| Exercises | `ExerciseEntry` and burned-calorie measurements | exercise commands and `IExerciseEntryReadService` in `FoodDiary.Application.Exercises` | Users access; Dashboard and TDEE as read-only projection consumers |
| Cycles | cycle profile, factors, symptoms, bleeding entries and fertility signals in `Modules/Cycles/Domain` | cycle commands and `ICycleReadService` in `Modules/Cycles/Application`; repository and EF model registration under `Modules/Cycles/Infrastructure` | Central `UserId`, unit of work and database lifecycle; Dashboard, Export and Presentation as read consumers |
| Export | synchronous privacy-sensitive diary/cycle read composition; owns no aggregate, retained file, or persistence model | export contracts and bounded CSV/file generation under `Modules/Export/Application`; PDF rendering, localized report text and safe image HTTP client under `Modules/Export/Infrastructure`; application identity and HTTP contract remain stable | Meals and Cycles semantic read services; Users current-access/password verification; Presentation transport |
| MealPlanning | meal plans plus shopping lists, items and provenance | MealPlans and ShoppingLists use cases grouped in `Modules/MealPlanning/Application`; `IMealPlanReadService`, `IShoppingListCreationService`, `IShoppingListReadService` | Users access, Recipes/Product projections |
| Wearables | provider connections and synchronization entries in `Modules/Wearables/Domain` | module-owned ports/use cases, persistence, credential protection and provider clients under `Modules/Wearables` | Central Users identity and database lifecycle |
| Marketing Attribution | attribution events and conversion state | attribution command, conversion recorder and summary read service | Authentication and Billing call semantic capabilities |
| Lessons | nutrition lessons and user lesson progress | isolated application capability in `FoodDiary.Modules.Lessons.Application`, lesson queries/progress command, `ILessonAdministrationService` | Users access; Admin invokes the owner administration capability and consumes admin projections |
| Daily Advice | localized daily advice content | daily-advice query and `IDailyAdviceReadService` | Dashboard invokes the query as a read-only composed-view dependency |
| Content Reports | user-submitted reports and moderation status | report creation command, `IContentReportAdministrationService`, moderation projections | Users access; Admin invokes owner moderation capability and read projections |
| AI | AI usage, prompt templates and AI orchestration policy | isolated application capability in `FoodDiary.Application.Ai`, usage summaries, `IAiPromptAdministrationService` | Images access, Users access, provider adapters; Admin consumes projections |
| USDA Catalog | imported USDA foods/nutrients and product-link relationships | USDA commands/read services and read-model search projection | Products may consume the suggestion projection; Meal nutrition is a read-only calculation input |
| OpenFoodFacts Cache | cached external product documents and refresh lifecycle | `Modules/OpenFoodFacts`: cached product-search contract, application orchestration, cache entity, persistence and provider adapter | Products consumes Contracts only; central Infrastructure retains DbContext/migrations/snapshot |
| Dashboard | composed user-facing read model; owns no source aggregates | dashboard query/read services | Approved read models from contributing modules |

## Fasting pilot boundary

Fasting was the first module migrated to an executable vertical-boundary guardrail and remains the reference example for the migration pattern.

### Ownership

Fasting exclusively owns mutation of:

- `FastingPlan`;
- `FastingOccurrence`;
- `FastingCheckIn`;
- `FastingSession`;
- `FastingTelemetryEvent`.

The logical module root is `Modules/Fasting`. Stable cross-module reads and operational job contracts live in `Contracts`; implementation slices live in `Application`; repository ports and internal persistence projections live in `Application/Abstractions`; aggregates, enums, and identifiers live in `Domain`; repositories live in `Infrastructure/Persistence`; and EF configurations live in `Infrastructure/Model`. Existing Fasting domain CLR namespaces are intentionally preserved while files move, preventing an accidental EF model-identity or schema change.

Other application modules must not acquire Fasting repositories. The shared `FoodDiaryDbContext`, migrations, and model snapshot remain in central `FoodDiary.Infrastructure`; it references only the module's Domain and persistence-model projects. Module Infrastructure references the shared context, while central Infrastructure must not reference the module Infrastructure project, keeping the project graph acyclic.

### Approved dependencies

Fasting Application may depend on:

- cross-cutting `FoodDiary.Application.Common` behavior;
- Users application/application-abstraction `Common` contracts, including `ICurrentUserAccessService`, to establish the acting user boundary;
- Notifications application/application-abstraction `Common` contracts to create, deduplicate and deliver fasting notifications, including `INotificationClientRefreshService` for post-commit client refresh;
- its own contracts, models and domain types.

Composition roots may reference the implementation project to call `AddFastingModule`. Runtime consumers such as Dashboard and job implementations reference `FoodDiary.Modules.Fasting.Contracts`; a job host may additionally reference the implementation project solely because it is also a composition root.

It must not acquire repositories or application services from other features without updating this document and the architecture guardrail intentionally.

### Approved consumers

- Presentation maps Fasting HTTP contracts to Fasting commands/queries.
- JobManager invokes Fasting scheduling as an operational adapter.
- Dashboard consumes `IFastingReadService` and Fasting projection models to compose a screen-level read model. It receives no Fasting repositories and has no Fasting write capability.

### Current compromise

`IFastingReadService` and its stable projection contract live in `Modules/Fasting/Contracts`, allowing Dashboard to consume the Fasting-owned read capability without referencing the Fasting implementation project. Keep future cross-module reads on similarly narrow owner contracts.

## Evolution checklist

When changing a module boundary:

1. Identify the owner of every written aggregate/table.
2. Classify each cross-module call using the interaction table above.
3. Prefer an existing narrow contract; do not inject a foreign repository.
4. Add a public module contract only when a real consumer exists.
5. Update this map and an ADR when ownership or allowed dependency direction changes.
6. Add or extend an architecture test before migrating the next module.

## Users assembly boundary

Users owns the `User`, `Role`, `UserRole` and `UserRoleAuditEvent` aggregates. The full `IUserProfileReadService` belongs to Users.Application. Recipes asks `IUserLanguageReadService` for the preferred language when creating a recipe without an explicit language. Dietologist verifies the relationship and then requests only the client’s targets through `IUserClientGoalsReadService`.

The aggregate-oriented `IUserContextService` remains internal to the Users application module. Cross-module consumers use `ICurrentUserAccessService` or another narrow owner contract instead of acquiring `IUserContextService` or a Users repository. `CurrentUserAccessResolver`, `UserIdParser` and the profile-composition ports live in `Modules/Users/Contracts`, so ordinary application modules do not need the Users implementation namespace merely to validate an acting user.

AI, Dashboard, Dietologist, Gamification, Hydration, TDEE and Weekly Check-In use dedicated projection contracts from `Modules/Users/Contracts`. Their application services receive only the fields required by their calculation or display behavior; they do not receive the `User` aggregate.

The Users application implementation now lives in the dedicated `FoodDiary.Application.Users` assembly. Executable hosts register it through `AddUsersModule()`, while other application modules continue to depend only on abstraction-level capabilities and projection models.

Authentication delegates password authentication, successful-authentication recording, account restoration, Google and Telegram authentication/linking, email-verification token issuance/completion and password-reset issuance/completion to `IUserAuthenticationIdentityService`. Registration and initial-admin bootstrap use `IUserAuthenticationRegistrationService`. Authentication remains responsible for validating provider assertions, replay protection, raw token generation and session/JWT issuance, while Users owns identity uniqueness checks, credential hashing, credential verification, one-time-token validation and aggregate mutation. Authentication handlers receive only results, `UserModel`, delivery data or `UserAuthenticationPrincipalModel`; they never acquire the `User` aggregate.

Admin reads and mutations use `IUserAdministrationReadService` and `IUserAdministrationMutationService`; impersonation obtains only `UserAuthenticationPrincipalModel`. Notifications reads preferences through `IUserNotificationProfileReadService` and submits changes through the write-only `IUserNotificationProfileService`. Billing uses `IUserBillingService` for an immutable billing profile plus trial and Premium-role operations. These boundaries keep aggregate mutation inside Users and are protected by architecture tests.

## Notifications boundary

Notifications is protected by an executable vertical-boundary guardrail and physically owns Application, Application/Abstractions, Domain, Infrastructure and Infrastructure/Model under `Modules/Notifications`. No separate Contracts project is needed: semantic capabilities and immutable payloads already form the application-facing contract. Legacy Application assembly identity and CLR namespaces remain stable.

The shared context, migration history and snapshot remain central and explicitly apply the module model. Notification outbox records and processors are module-owned; the common lifecycle interface lives in `Shared/FoodDiary.Outbox.Abstractions` to avoid a context/model cycle, while multi-stream claim/processing/dead-letter replay remain central. User preference fields stay Users-owned, and HTTP/SignalR and JobManager remain adapters. See `docs/ai/notifications-ownership-inventory.md` for the verified inventory, privacy/reliability boundaries and compatibility rationale.

### Ownership

Notifications exclusively owns mutation of:

- `Notification`;
- `WebPushSubscription`;
- notification preferences stored with the owning user lifecycle;
- `NotificationWebPushOutboxMessage` and its delivery state.

### Public write boundary

Other application modules create notification state through `INotificationWriter` or an explicit Notifications command. They must not acquire Notifications aggregate, lookup, read-model, read or write repositories. Cross-module reads, deduplication and client refreshes use semantic Notifications APIs, including `INotificationDeduplicationService`.

Current producers include Fasting, Dietologist, Authentication and RecipeComments. The writer is intentionally an application port: it preserves a synchronous transactional notification write without exposing persistence ownership.

### Approved dependencies and adapters

Notifications Application may depend on abstraction-level Users access contracts to resolve and validate the notification owner. Queries read preferences through `IUserNotificationProfileReadService`. On a change, Notifications passes only the requested settings to `IUserNotificationProfileService`. Users loads the aggregate once, checks access and the resulting reminder order, and returns the updated preferences for the response and audit. The test email command reads only the accessible recipient and language through `IUserEmailRecipientReader` and calls the transport immediately so failures reach the caller. JobManager may invoke cleanup and web-push outbox processor contracts. Presentation may implement live `INotificationPusher` and test scheduling adapters. Resources implements notification text rendering. None of those adapters owns notification state.

Web-push delivery uses `IWebPushDeliveryAudienceService`. Notifications resolves user preferences, selects active subscriptions, prunes expired entries and removes provider-rejected subscriptions; its Infrastructure provider adapter receives only delivery-ready endpoint material. Presentation test scheduling refreshes clients through `INotificationClientRefreshService`, never through notification repositories or direct pusher orchestration.

### Current read-side compromise

Fasting and Dietologist client refreshes now use the semantic `INotificationClientRefreshService` boundary. Users profile composition uses `IWebPushSubscriptionReadService` instead of the subscription read-model repository. These migrated modules are protected from regaining direct Notifications read-model repository dependencies. Remaining consumers must be classified and migrated before the repository contracts can become fully internal to Notifications.

## Billing boundary

Billing is physically owned under `Modules/Billing` and protected by executable vertical-boundary guardrails. The application project preserves the `FoodDiary.Modules.Billing.Application` assembly identity; the shared `FoodDiaryDbContext`, migration history and snapshot remain central.

### Ownership

Billing exclusively owns mutation of:

- `BillingSubscription`;
- `BillingPayment`;
- `BillingWebhookEvent`;
- provider and external-payment identifiers associated with those aggregates.

Other application modules must not acquire Billing repositories. Billing persistence implementations and EF configurations live under `Modules/Billing/Infrastructure`; the shared `DbContext` exposes Billing sets through its dedicated partial and applies the module persistence model explicitly.

### Public capabilities and adapters

- Presentation invokes Billing commands and queries for checkout, portal, trial, overview and webhooks.
- JobManager sends `RenewDueSubscriptionsCommand` from Billing.Contracts through `ISender`; the Billing Application handler owns renewal orchestration and explicit per-item transactions.
- Owning module Infrastructure implements provider gateways and public provider configuration; shared transport code is limited to narrow reusable adapters/primitives.
- Admin consumes its dedicated projection-oriented admin Billing read service, not Billing aggregates.

### Transaction and idempotency boundary

Webhook and renewal workflows use `IBillingTransactionRunner` as a narrow explicit transaction boundary. Provider event IDs and external payment IDs are protected by database uniqueness constraints; duplicate races are translated to already-processed semantics. This is intentionally stronger than a check-before-insert alone.

### Approved collaborators

Billing uses `IUserBillingService` to resolve a billing-specific account projection, start the application trial and synchronize Premium membership without loading or mutating the `User` aggregate. Premium role transitions emit through the Billing-owned `IBillingMarketingConversionRecorder` port, implemented by the extracted Marketing module. New collaborators require an intentional ownership-map and guardrail update.

## Products and Recipes boundaries

Products and Recipes are separate modules, even though both participate in the food catalog experience. They have different aggregates, write lifecycles and consumers. Their shared UI purpose does not transfer data ownership.

### Products ownership and API

Products owns `Product` mutations and product overview/search projections. Other modules must not acquire product aggregate repositories. MealPlanning uses `IProductShoppingReadService` for shopping list names, categories and units. Recipes checks product units and revisions via `IProductMeasurementReadService`. Meals uses `IProductNutritionReadService` for new items and keeps saved nutrition snapshots for existing items. These three reads apply the same owner or public filter. Catalog and Favorites use `IProductOverviewReadService` for detailed cards and galleries.

Products may collaborate with Users, Images, FavoriteProducts, RecentItems and external catalog sources such as USDA/Open Food Facts through narrow contracts. Its persistence registrations and aggregate configuration are kept in Products-owned infrastructure modules.

### Recipes ownership and API

Recipes owns `Recipe`, `RecipeIngredient` and `RecipeStep` mutations and recipe overview/search projections. RecipeComments, RecipeLikes and FavoriteRecipes remain separate interaction modules and do not gain ownership of the Recipe aggregate.

RecipeCommunity uses `IRecipeAccessService` for the visible recipe ID and owner ID. When someone other than the author deletes a comment, the query requires recipe ownership. Recipes uses `IRecipeLookupService` to validate nested recipes and cycles. Meals reads serving values and revisions through `IRecipeNutritionReadService`. The projection uses the same nutrition policy and visible ingredient units as the catalog. Favorites retains the detailed overview. Recipe nutrition mutation uses `IRecipeNutritionWriter`.

### Infrastructure composition

The historical empty `AddFoodPersistence` and `AddModerationPersistence` hooks and their `AddFeatureRepositories` wrapper are removed. `AddInfrastructure` explicitly composes only the shared Audit and Email persistence mechanisms; hosts compose Products, RecentItems, Meals, Recipes and moderation owners through their module registration facades. Module EF configurations remain in `Modules/<Module>/Infrastructure/Model` and are applied explicitly by the shared context.

## Meal Diary and RecentItems boundaries

### Meal Diary ownership

The physically isolated `FoodDiary.Application.Meals` project and its domain and persistence vocabulary consistently use `Meal`/`Meals`. The Meal Diary module owns `Meal`, `MealItem`, `MealAiSession` and `MealAiItem` mutations.

Other modules must not acquire `IMealRepository`, `IMealReadRepository` or `IMealWriteRepository`. User-facing consumers use `IMealReadService`; reporting and calculation modules use purpose-specific read projections such as meal, activity and product-nutrition contracts. FavoriteMeals now reads the source meal through `IMealReadService` rather than materializing a foreign aggregate.

Meal Diary may use Products and Recipes lookup APIs for nutrition resolution, Images for asset lifecycle, Users access contracts, FavoriteMeals projections, RecentItems usage recording and shared nutrition validation rules from Application Abstractions.

### RecentItems ownership

RecentItems owns `RecentItem` and its ordering/update semantics. It exposes two semantic capabilities:

- `IRecentItemUsageReadService` for recent product/recipe ordering;
- `IRecentItemUsageRecorder` for recording usage after meal mutations.

Products, Recipes and Meals must not acquire RecentItems repositories. Repository contracts remain adapter-facing persistence details behind those capabilities.

### Infrastructure placement

Meal persistence registrations live in `DependencyInjection.Meals.cs`, RecentItems registrations in `DependencyInjection.RecentItems.cs`, and their EF configurations in owned `Configurations/Meals` and `Configurations/RecentItems` folders.

## Users and Authentication boundaries

Users and Identity are separate collaborating modules around one identity lifecycle. Users owns the `User`, `Role`, `UserRole` and `UserRoleAuditEvent` aggregates/state, including credential verification and account lifecycle mutation. Identity is physically isolated in `FoodDiary.Modules.Identity.Application` and owns login/register/restore orchestration, refresh-token sessions, login-event history and message composition. Authentication and Email remain logical feature areas inside that assembly.

Identity Infrastructure registers login-event persistence and retention through `AddIdentityPersistence`.
EmailTemplates registers the catalog and cached localized reader through `AddEmailTemplatesModule`.
JWT/password algorithm adapters are registered separately through
`AddIdentityAuthenticationInfrastructure`. Users owns credential operations/state
while consuming the hasher port; JwtOptions/API validation keep their owners.
Ordinary AdminSsoService belongs to the same Identity authentication registration;
Admin's distinct impersonation protocol and shared one-time code store/API Redis
adapter retain their owners. See `docs/ai/identity-sso-ownership.md`.
Email outbox remains shared technical delivery for fully prepared messages.
Its reporting join to Users does not transfer User ownership. Shared DbContext,
migrations/snapshot and mail transport stay with their existing owners; Identity
owns the Telegram replay guard and Users owns the tracked UserRepository. See
`docs/architecture/infrastructure-boundary-audit.md`.

### Users public capabilities

Other modules must not acquire `IUserRepository`, `IUserLookupRepository` or `IUserWriteRepository`. Instead they use intent-specific APIs:

- `ICurrentUserAccessService` and feature-specific projection services for active-user access;
- `IUserRoleMembershipService` for role membership changes;
- `IUserAdministrationReadService` and `IUserAdministrationMutationService` for privileged administration workflows;
- `IUserAuthenticationIdentityService` and `IUserAuthenticationRegistrationService` for authentication, registration, account restoration, credential-token workflows and external identities;
- `IUserNotificationProfileReadService` for notification preferences and `IUserNotificationProfileService` for preference updates
- `IUserEmailRecipientReader` for the current recipient of a test email
- `IUserCalendarProfileReadService` for account identity and time zone in Statistics and MCP
- `IUserDiaryGoalsReadService` for dated calorie targets and the current water goal in Statistics
- `IUserBillingService` for billing identity, trial state and Premium-role operations.

The public cross-module capabilities return projection models rather than the `User` aggregate. Aggregate-oriented lookup/write contracts remain persistence ports for Users implementations and adapters, not APIs for neighboring application modules.

### Authentication boundary

Authentication orchestrates credentials, external identity validation, token issuance, email verification/reset and refresh-session lifecycle. Its handlers do not acquire Users repositories or the `User` aggregate: password authentication, registration, restoration and identity mutation flow through Users capabilities that return narrow projections for token issuance.

Refresh sessions and login events remain Authentication-owned persistence contracts. Password hashing, JWT generation, Telegram/Google verification and SSO are adapters behind Authentication abstractions.

### Infrastructure placement

User/role EF configurations live in `Configurations/Users`. Refresh-token session and login-event configurations live in `Configurations/Authentication`. The shared Users `DbContext` partial is a physical persistence convenience and does not merge business ownership.

## Images and Favorites boundaries

Images owns `ImageAsset`, `ImageAssetId`, upload validation, cleanup policy and the durable object-deletion outbox. `ImageAssetId` lives in the Images contract project for ID-only consumers; `ImageAsset` lives in Images Domain and depends one-way on Users-owned `User`/`UserId`. `MealAiSession` retains only the ID seam, while Meals and Dashboard resolve URLs in persistence projections and preserve the existing optional foreign key. The Application assembly uses `FoodDiary.Modules.Images.Application`; namespaces follow project folders. The outbox persistence type/configuration remains central because it participates in the shared outbox engine and migration model. Other modules use `IImageAssetAccessService` and `IImageAssetCleanupService`; they must not acquire image repositories. AI image analysis resolves and validates ownership through the Images capability rather than loading `ImageAsset` persistence directly. See `docs/ai/images-domain-extraction.md`.

FavoriteProducts, FavoriteRecipes and FavoriteMeals are three cohesive feature slices inside the single physical `FoodDiary.Application.Favorites` module. Each slice owns its favorite entity and exposes commands plus a semantic read service, while sharing one composition boundary because they have the same lifecycle, dependency profile and relationship-focused responsibility. Products, Recipes and Meal Diary consume those read services rather than favorite repositories.

Favorites consumes source readers implemented by Meals, Products and Recipes through `Modules/Favorites/Contracts`. Meals also consumes `IMealFavoriteReadService` from that same project. Public read projections and source DTOs belong to Contracts; repositories, persistence projections and errors stay in Application/Abstractions. Foreign modules must not reference these internal ports. Scalar IDs belong to their Domain.Contracts owners; central Errors facades are retired. See `docs/ai/favorites-contracts-extraction.md`.

Images EF/outbox configuration belongs to `Modules/Images/PersistenceModel`. Favorite relationship configurations live in `Modules/Favorites/PersistenceModel/Configurations`, with repositories separated by slice under module Infrastructure. Shared context/migrations remain central.

## Dietologist relationships and recipe social boundaries

Dietologist also owns collaboration audit rule selection and its SaveChanges
interceptor. Central persistence resolves the existing EF interceptor port after
domain-event dispatch; AuditEntry, its table/mapping and generic reader/writer stay
central. No central-to-module-adapter reference is introduced. See
`docs/ai/dietologist-audit-persistence.md` for composition and transaction evidence.

Dietologist Relationships owns invitations, relationship permissions and recommendations. Users profile composition consumes `IDietologistInvitationReadService`; it no longer queries the Dietologist read-model repository directly. Notification production uses Notifications writer/refresh capabilities, while role changes use the Users role-membership capability.

Its owned Domain, Application, Application Abstractions, EF configuration model, persistence adapters, HTTP transport, and focused tests are physically isolated under `Modules/Dietologist`. The shared `FoodDiaryDbContext`, historical migrations, model snapshot, shared Presentation kernel, and genuine cross-module integration tests remain central. Relationship authorization continues to flow through current-user access plus explicit relationship permissions; extraction does not expose repository implementations or broaden client-health-data access.

RecipeCommunity is the physical application module for the separate RecipeComments and RecipeLikes logical feature areas. Both may use `IRecipeAccessService` to validate the target recipe, but neither owns or loads the Recipe repository directly. Other modules consume their read services and commands rather than comment/like repositories.

Dietologist invitation/recommendation configurations live in `Modules/Dietologist/PersistenceModel/Configurations`. Recipe comment/like configurations live in `Configurations/RecipeSocial`; repository ownership remains separated in the corresponding persistence folders.

## Health Tracking boundaries

Health Tracking is a product area composed of four independently owned modules rather than one shared write model:

- Body Metrics owns `WeightEntry` and `WaistEntry`;
- Hydration owns `HydrationEntry`;
- Exercises owns `ExerciseEntry`;
- Cycles owns cycle profiles, factors, symptom and bleeding entries, and fertility signals.

Only the owning module may acquire its aggregate or write repositories. Other modules perform mutations through commands and consume stable read services or dedicated projection contracts. Sharing a tracking screen or contributing to the same health calculation does not grant repository ownership.

Dashboard is a composed read model. Its production infrastructure adapter may query the shared database to build an optimized projection, but it owns none of the contributing aggregates and exposes no mutation capability. The application fallback read path is likewise projection-only. Statistics is physically isolated in `Modules/Statistics/Application` and composes Dashboard and Body Metrics projections without owning their aggregates, persistence, or a separate contracts surface. Weekly Check-In, TDEE and Gamification are calculation/read modules: they may consume Body Metrics, Hydration, Exercises, Meal Diary and Dashboard statistics projections, but must not acquire their aggregate or write repositories.

The Dashboard application fallback now consumes `IWeightEntryReadService`, `IWaistEntryReadService`, `IHydrationEntryReadService` and `IExerciseEntryReadService`; it no longer acquires even read repositories from Health Tracking. Health repository isolation is therefore complete for all foreign Application modules.

Body Metrics and Exercises configurations live in their module-owned `Infrastructure/Model` projects. Hydration and Cycles configurations live in their module-owned `Infrastructure/Model` projects and are applied by the central `FoodDiaryDbContext`. Architecture tests protect both application repository boundaries and configuration placement.

## Planning, Wearables and Marketing boundaries

MealPlanning is the shared physical logical-module boundary under `Modules/MealPlanning` for the separate MealPlans and ShoppingLists logical owners. Meal Plans reads its own aggregate and submits a `ShoppingListCreationRequest` through `IShoppingListCreationService`; Shopping Lists alone constructs and persists the `ShoppingList` aggregate. Grouping the related planning workflow in one assembly does not transfer write ownership between its aggregates. Both aggregate graphs, their IDs, ShoppingLists events and source enum live in the module Domain with stable CLR namespaces; their EF configurations remain separated under `Modules/MealPlanning/PersistenceModel/Configurations/ShoppingLists` and `MealPlans`. ShoppingList keeps a one-way relationship to Users-owned User through scalar `UserId` and `ShoppingList.User`; the schema-equivalent mapping has no inverse CLR navigation on User. See `Modules/MealPlanning/AGENTS.md`.

Wearables owns provider connections and synchronization history under `Modules/Wearables`. Application abstractions, use cases, domain, persistence model, infrastructure, Fitbit HTTP client and typed options are module-owned; the application project preserves the `FoodDiary.Application.Wearables` assembly identity. Complete registration flows through infrastructure `AddWearablesModule` plus its explicit provider registration, while `FoodDiary.Application.Runtime` does not aggregate it. OAuth-state and token protection remain inside module infrastructure. The shared `FoodDiaryDbContext`, historical migrations, and snapshot remain central, and the context applies the module persistence model through `ApplyWearablesPersistenceModel`. No recurring background wearable sync is registered today; synchronization remains an explicit application command.

Marketing owns attribution events and conversion state under `Modules/Marketing`. Its application assembly preserves the `FoodDiary.Application.Marketing` identity and registers handlers and services through `AddMarketingApplication`; module Infrastructure exposes the complete `AddMarketingModule` composition facade. Authentication records attribution through the command API, Billing emits premium conversion through its consumer-owned `IBillingMarketingConversionRecorder` port, and reporting uses the attribution summary read service. Repository ports are module-owned, while the EF configuration and adapter live in module Infrastructure. The shared `FoodDiaryDbContext`, historical migrations, and model snapshot remain central.

Operational cleanup remains owned by the corresponding application module. JobManager invokes `IMarketingAttributionCleanupService` and `IAuthenticationLoginEventCleanupService`; batching and repository access stay inside Marketing and Authentication. A JobManager architecture guardrail prohibits jobs from acquiring any `I*Repository` contract.

## Lessons and Daily Advice boundaries

Lessons owns `NutritionLesson`, `UserLessonProgress` and `LessonCategoryDefinition`. A category can have a different label, icon and color in each locale. Admin sends create, update, delete and import commands through Lessons contracts and reads management projections. Lessons handles tracking and persistence. EF mappings live in `Modules/Lessons/PersistenceModel/Configurations`.

Daily Advice is a read-oriented content module that owns `DailyAdvice`, `DailyAdviceId`, storage, selection behavior, its repository port/adapter, and EF configuration under `Modules/DailyAdvices`. Dashboard composes it by sending the Daily Advice query through the module Application surface; it does not acquire the repository, Domain, or Infrastructure. Legacy CLR namespaces and EF model identity remain stable, while the shared `FoodDiaryDbContext`, migrations, and model snapshot remain central.

## Persistence configuration ownership

Direct acquisition of `FoodDiaryDbContext` is confined to `FoodDiary.Infrastructure/Persistence`, EF migrations/design-time infrastructure and the persistence composition root. Provider caches and lifecycle jobs that query EF are persistence adapters and live under their owning module folders (`Persistence/Ai`, `Persistence/Email`, `Persistence/Users`). An architecture test prevents application-neutral `Services` or future technical folders from becoming alternate data-access layers.

Every EF entity configuration is grouped under an owning module folder. The `Persistence/Configurations` root must contain no loose configuration classes; an architecture test enforces this invariant. Shared use of `FoodDiaryDbContext` therefore remains a physical deployment choice rather than an implicit shared-ownership signal.

Remaining central technical adapters are limited to genuinely cross-module infrastructure. Extracted USDA domain, persistence, provider HTTP and in-memory detail caching live under `Modules/Usda`; Products Domain references USDA Domain one-way for the accepted scoring and EF navigation seam described in ADR 0027.

Executable hosts, shared Presentation, Initializer and JobManager may not inject repository contracts. They invoke application capabilities or compose explicit module/shared adapters. This is enforced across all primary backend adapter projects by a single architecture guardrail.

Repository-shaped cross-module projections are no longer allowlisted. Admin reporting/content/audit screens, Gamification, Weekly Check-In, Export, USDA micronutrient calculation and USDA product suggestions all use semantic owner capabilities. Architecture tests reject new foreign repository consumers, including read-model repositories.

Meal Diary exposes `IMealActivityReadService` and `IMealExportReadService`. The USDA daily micronutrient query uses its own `IUsdaMealNutritionReadService` implemented directly by `MealProductNutritionQuery` in `FoodDiary.ReadModel.Composition`. USDA exposes `IUsdaProductSuggestionReadService` to Products. These APIs preserve optimized read paths without exporting persistence vocabulary.

## Administrative content capabilities

Admin is an orchestration and management surface, not the owner of every entity visible in its screens. Content Reports owns moderation transitions through `IContentReportAdministrationService`; AI owns prompt-template upserts through `IAiPromptAdministrationService`; EmailTemplates owns template upserts through `UpsertEmailTemplateCommand`. Admin consumes owner-side administration read capabilities for grids, summaries and detail screens and does not acquire these modules' repositories.

The legacy email repository abstractions still live under the `Admin` abstraction namespace. Runtime ownership is nevertheless assigned to Email and enforced at the Application boundary. Moving those adapter-facing contracts can be done separately when the namespace churn is justified; it is not required to preserve the behavioral boundary.

## External catalog boundaries

USDA and OpenFoodFacts are separate catalog adapters with separate cache/import lifecycles. USDA owns imported food/nutrient data and USDA-product link persistence. Products may consume the USDA read-model suggestion projection, while other consumers use USDA read services; they may not acquire the USDA aggregate or link repositories. OpenFoodFacts owns its cached-product repository and exposes cached search behavior rather than its persistence contracts.

## Exercises physical ownership

Exercises owns Application, repository Abstractions, stable read Contracts, Domain, Infrastructure and PersistenceModel under `Modules/Exercises`. Dashboard and TDEE reference Contracts only. The application assembly and existing CLR namespaces remain stable. `ExerciseEntry.User` uses a unidirectional relationship (`WithMany()`) to Users-owned User, with UserId supplied by Users Domain.Contracts. Generic DomainGuard is public in shared Primitives; no central Domain friend access is involved. Central `Errors.Exercise` remains a compatibility facade over module-owned ExerciseErrors, with central Abstractions referencing module Abstractions one-way. Shared DbContext, historical migrations and snapshot remain central; ApplyExercisesPersistenceModel registers the mapping explicitly. Full registration is AddExercisesModule from module Infrastructure; Application exposes AddExercisesApplication. No Exercises provider or job is owned.

## RecipeCommunity logical module

`Modules/RecipeCommunity` owns Application (RecipeComments/RecipeLikes), Application/Abstractions, Domain, Infrastructure and Infrastructure/Model. Legacy application assembly and CLR namespaces remain stable. RecipeCommunity entities and IDs remain separate from Users and Recipes Domain owners through one-way User/Recipe navigations. Shared context/migrations, HTTP and ContentReports reportability projection remain with their owners; no extra Contracts or provider layer. See `docs/ai/recipecommunity-ownership-inventory.md` for sources and compatibility seams.

## Ai physical ownership

`GetCompletedFoodRecognitionQuery` exposes a completed result to Meals. Ai checks ownership and completeness and matches local names to nutrition items by English name. Meals validates the meal fields and owns creation and operation replay. The job status API keeps its own model.

Ai owns Application, Application/Abstractions, Domain, Infrastructure/Model and Infrastructure under `Modules/Ai`. Application keeps its legacy assembly/CLR identity. AiUsage/AiPromptTemplate and quota ledger ownership, provider/cache/consent semantics, Users identity/profile and shared DbContext seams and consumers are source-audited in `docs/ai/ai-ownership-inventory.md`. Admin invokes semantic administration capabilities; Meals AI entities remain Meals-owned. Provider HTTP/options live in Ai Infrastructure. Focused tests live under Modules/Ai/tests; central PostgreSQL/HTTP/mixed suites remain with their owners.

## Dashboard logical extraction

`Modules/Dashboard` owns Application, Application/Abstractions, Contracts and
Infrastructure. It is a read composer with no Domain or PersistenceModel. Stable
statistics contracts retain their CLR namespaces and are referenced one-way by
central Abstractions for Statistics/Cycles/WeeklyCheckIn/Tdee/Gamification consumers.
Optimized projection readers own no contributing aggregates. Shared DbContext,
migrations/model snapshot and shared Presentation kernel remain central; Dashboard HTTP transport lives under its module Presentation project. Hosts explicitly call
`AddDashboardReadServices` after infrastructure registration; Application fallback
registration remains `AddDashboardModule`. Scoped concrete/interface aliases and
query behavior are preserved. Owned application/adapter tests live under module
tests; mixed DI/date, shared PostgreSQL and HTTP suites remain central.

## Recipes physical ownership

Recipes use cases, ports, read contracts, persistence model and adapters live under `Modules/Recipes`. Recipe, steps, ingredients, recipe-only value objects and events live in Recipes Domain; recipe IDs live in Recipes Domain.Contracts. Removed inverse CLR navigations remain absent, while explicit unidirectional mappings preserve the existing database relationships. Shared context/migrations/snapshot and cross-module tests stay central. Hosts compose AddRecipesModule; JobManager uses AddRecipesPersistence without adding application handlers. See `docs/ai/recipes-ownership-inventory.md`; this is not full Domain/database isolation.

## Identity Telegram replay persistence

Telegram replay guard/DI belongs to Identity Infrastructure, while its technical
consumed-assertion record and mapping belong to Identity PersistenceModel. This
does not move User state, provider validation, JWT/SSO or shared DbContext/migrations.
See `docs/ai/identity-telegram-replay-persistence.md` for the bounded follow-up.

## Admin physical ownership

Admin Infrastructure owns AdminUserRoleAuditRepository and its two scoped DI
aliases as a read projection. UserRoleAuditEvent and its mappings remain Users
owned; the shared context, migration history and Admin HTTP authorization are
unchanged. Focused provider/registration tests live under Modules/Admin/tests.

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

## Products physical ownership

Products owns Product, ProductId contracts, product-only value objects, use cases,
ports, persistence adapters, EF model and focused tests under `Modules/Products`.
User/Product and Product/MealItem are unidirectional EF relationships; shared
context/migrations and composition lock remain central. Hosts explicitly
compose AddProductsModule; JobManager adds AddProductsPersistence without new
handlers. See `docs/ai/products-ownership-inventory.md` for the boundary and
coordinated-rebuild compatibility promise.

## Owner lifecycle and transaction entry

ADR 0030 refines the remaining shared-context boundaries: Users coordinates
owner-side purge participants; Recipes reads immutable product snapshots; Products
and Recipes keep scalar foreign keys with unchanged relational mappings. Meals
supplies TDEE daily calories independently of Dashboard. Top-level transaction
runners reject pending caller changes and existing transactions. The module graph
now records direct owner-contract references and explicitly acknowledged combined
cycles separately from its acyclic Application API edges. See
`docs/adr/0030-owner-lifecycle-and-transaction-boundaries.md` for scope and invariants.

## Runtime collaboration and projections

The separate `docs/architecture/runtime-module-boundaries.json` inventory exposes foreign implementations of consumer-owned ports, including Users-to-Identity session revocation and owner purge participants. Reference direction and execution direction are different views. Synchronous owner capabilities normally join the caller unit of work; they must not save another caller's pending changes. See ADR 0035.

Users Infrastructure owns narrow persisted profile projections. Dashboard consumes Meals' tenant-scoped batch ingredient display service; snapshot/fallback rules and quality calculations stay with Meals. Products/Recipes composition uses Serializable transactions and whole-attempt retries, with no global advisory lock.

## Narrow consumer ports

RecentItems.Contracts exposes usage reading/recording and immutable records; its
repository composition ports remain internal. Billing.Contracts owns the conversion
recorder implemented by Marketing. Dietologist.Contracts exposes Dashboard access
and permission results while Dietologist retains relationship authorization. These
contracts require no database, provider or HTTP changes. Foreign business modules
must consume Contracts rather than another module's Application.Abstractions.
