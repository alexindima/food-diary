# Architecture Test Guidelines

Keep the replay matrix in docs/backend/BACKEND_API_CONTRACT_GOVERNANCE.md
synchronized with controller opt-ins. HttpWritePolicyTests checks the route,
key requirement and receipt policy. WriteBoundaryTests also checks that
subscription writers hold the owner lock in an atomic request and that
catalog transaction handlers preserve serializable reads with a key.
Use real PostgreSQL interleavings for the lock lifetime and snapshot behavior.

ADR 0058 adds the direct Users.Contracts principal projection to Identity
Presentation. Its focused presentation tests consume own Application/Contracts
models and Users.Contracts explicitly; record those references in the exact
matrix. The browser Nginx proxies use canonical Host and X-Forwarded-Host
headers on the main and admin sites, including the public and admin MCP
resource and discovery routes.
Controller dependency and claim parsing guards remain unchanged.

Architecture guards must discover current project roots and assert non-empty coverage
when the rule expects production sources. Do not freeze source-file counts or duplicate
exact project-reference lists from ProjectDependencyMatrixTests in extraction tests.
Retain unique ownership, public API, transaction and runtime registration constraints.

ConsumerTransactionBoundaryTests discovers all public module contract requests and
rejects transaction-owning requests except the reviewed HTTP/job entrypoints. Foreign
Application modules cannot acquire those entrypoints. AtomicMealBoundaryTests also
discovers handlers receiving immediate meal-evaluation writes and requires atomic
execution. Keep source-discovery negative fixtures and evidence links valid when
moving projects; see docs/architecture/ai-development-reliability.md.

QueryReadBoundaryScanner checks aggregate types in query handlers using Roslyn; scalar
and projection reads are legal regardless of repository naming. Keep all module
Application assemblies available to this test project for metadata resolution. Test
the scanner with aggregate, collection, tuple and scalar/projection examples.
PersistenceCapabilityScanner follows local no-tracking query aliases conservatively;
AsTracking and bulk writes remain capabilities even when aliases are involved.

The source dependency graph recognizes canonical Application/Contracts namespaces.
Domain IDs and enums, including legacy ID-only Images.Contracts, are excluded from
use-case edges. Reconcile source edges against the approved acyclic contract graph.

Initializer bootstrap adapters may dispatch owner requests; composition files may
register ISender but must not dispatch use cases themselves. Initializer stays free
of HTTP presentation. CrossModuleRequestBoundaryTests uses typeof references so moved
requests or handlers fail at compile time instead of relying on stale assembly strings.

ADR 0043 adds FoodDiary.Persistence.Runtime to technical source discovery and
the explicit dependency matrix. Its transitive closure excludes full-model and
module implementation assemblies. Composed readers consume ICompositionReadContext;
capability scanning must still detect AsTracking and bulk writes through that facade.

Narrow consumer closure checks also cover Identity, BodyMetrics, Images service
contracts and Products/Recipes/Cycles contracts. Foreign business modules cannot
reference these owners' internal Abstractions. Keep exact exported type ownership
and public error factory source paths aligned with their narrow contract owners.

NarrowConsumerContractTests checks the complete project-reference closure of
Users, Lessons and Notifications consumer contracts and rejects foreign business
module references to Notifications internal ports. RetiredDomainAssemblyTests
checks the actual assembly owners of the extracted value types and writer.

`DirectOwnerContractReferenceTests` prevents nine unused contract exports from returning to central Application.Abstractions and checks representative direct consumers. The exact dependency matrix protects every production/test ProjectReference; emitted assembly metadata audits complement, but do not replace, compile-time verification.

## Scope

ReadModelCompositionBoundaryTests prohibits foreign Domain references in module
Infrastructure and non-read persistence capabilities in the host-composed query
assembly. ModuleSourceCatalog and the reviewed inventory include that assembly.
ADR 0038 moves Admin role-audit SQL implementation there while retaining Admin
ports and focused provider tests; earlier module adapter ownership rules have
this exact exception.
Rules for `Tooling/tests/FoodDiary.ArchitectureTests/`.

## Role
- Encode architectural decisions as fast guardrail tests.
- Treat these tests as a source of truth for dependency direction, feature structure, source conventions, and service boundaries.

## Current Guardrails

- `GeneratedApiClientUsageTests` scans all current Telegram bot C# sources and rejects manual HTTP dispatch and FoodDiary route literals outside the exact generated output root. Keep its method-level forwarding/storage exceptions and negative alias/request fixtures narrow; it complements generated-output drift checks.

- `MigratedModuleNamespaceTests` enforces canonical project names and folder namespaces across Billing, BodyMetrics and ContentReports, including tests. BodyMetrics keeps only separate write and read-model repository ports. PhysicalProjectLayoutTests has no remaining BodyMetrics nesting exceptions.

- ClientTelemetry owns the logs endpoint and the client diagnostics processor. Keep the authenticated recording command in Fasting.Contracts and its transactional handler in Fasting.Application. ConsumerTransactionBoundaryTests permits this HTTP entrypoint and rejects foreign Application callers.
- AiPromptTemplates owns prompt templates, revision history, scenario template reads, selection and EF mappings. Ai keeps preview, testing, quota and provider execution. Use AiPromptTemplates.Contracts for the catalog and owner requests. Keep the provider and repositories behind the owner boundary.
- EmailTemplates owns localized template lookup, revision history, editing and EF mappings. Keep HTTP administration in Admin. Billing owns cancellation confirmation email rendering and outbox enqueue inside its per-candidate transaction. Identity has no forwarding command. Consumers dispatch requests from EmailTemplates.Contracts. Preserve the existing EmailTemplates and EmailTemplateRevisions tables and their ownership relationship.
- FeatureRollouts owns the feature registry, tester membership, rollout modes and the authenticated availability query. Keep the module's read model in FoodDiary.ReadModel.Composition, the tester-to-user FK in central composition and the user purge guard in FeatureRollouts Infrastructure. Other modules may consume its narrow Contracts. Admin routes do not transfer ownership to the Admin module.
- `ModuleContextFactoryBoundaryTests` compares coordinated registrations with the reviewed module names. Include a new coordinated module there. `LayeringTests` reconciles physical Presentation projects with the production project inventory.

- `PhysicalProjectLayoutTests` scans physical `.csproj` paths, including projects not yet in the solution, while pruning build caches and package folders. It rejects new nesting and stale entries in the exact legacy baseline. Move projects to sibling folders and remove resolved baseline entries; do not extend the baseline for new projects.

- PresentationContractBoundaryTests prohibits module-to-foreign-Presentation references. Reusable Presentation.Contracts contain wire DTOs only; Presentation.Mappings depend on narrow contracts and pure mappings, never controllers, handlers, framework/provider packages or persistence. Dashboard public snapshot/query declarations belong to Contracts; see ADR 0039.

- ConsumerAggregateContractTests protects Notifications writer requests and Lessons, EmailTemplates and AiPromptTemplates administrative result contracts from domain entity types, including transitively available types. It also prevents the migrated consumer applications from using those foreign aggregates; owner repository interfaces retain their aggregate capabilities.
- `BuildWorkflowGuardrailTests` requires a complete, disjoint backend CI project partition, independent fast/slow scheduling, bounded slow-group parallelism, and a final gate over all backend groups. `ContainerSupplyChainGuardrailTests` checks locked restore for both the full solution and generated group solutions.
- Wiki CI guardrails retain independent focused checks, complete focused smoke shards and Full audit workers, the stable required aggregate gate, explicit PR-only audit skipping, and all compatibility/reporting checks. Gate outcome contracts cover success, failure, cancellation, and skip combinations.
- ProviderAdapterOwnershipTests protects moved provider sources, one-way shared helper dependencies and explicit API/JobManager composition without adding providers to Initializer. Identity's Google/Telegram providers need no Integrations dependency; Images shares only existing URI/telemetry helpers. ExternalHttpClientGuardrailTests scans all six module provider roots; relocation must not remove response-bound/cancellation guard coverage.
- `ProjectDependencyMatrixTests` owns the production project reference matrix. Add every new production `.csproj` there.
- `LayeringTests` protects primary FoodDiary layer direction.
- `MailRelayArchitectureTests` and `MailInboxArchitectureTests` protect service-specific layer direction and runtime database separation.
- `ApplicationGuardrailTests` protects application-layer conventions and prevents shared buckets from regrowing.
- `RequestFolderConventionTests` requires every application command and query slice to live in its own feature folder.
- `BusinessModuleBoundaryTests` protects governed vertical module ownership, EF configuration placement, and the explicit cross-module projection allowlist.
- `AsyncMethodGuardrailTests` uses Roslyn syntax parsing for async suffix and cancellation-token rules.
- `CollectionEndpointPaginationTests` distinguishes offset (`Page` + `Limit`), cursor (`Cursor` + `Limit`), and limit-only bounded collections. It requires finite validation bounds in both `*HttpQuery` models and direct controller query parameters, caps page limits at 100 and bounded collection limits at 1000, and rejects mixed pagination shapes, legacy names, and misleading `GetAll`/`ListAll` HTTP GET action names.
- `ClientPackageBoundaryTests` protects MailRelay/MailInbox client packages from server-side coupling.
- `HostCompositionBoundaryTests` protects host-only concerns from leaking into application/presentation/resource projects.
- `ContainerSupplyChainGuardrailTests` requires production images to carry provenance and SBOM metadata, resolve to image indexes, and be signed and verified before deployment.
- `DockerfileDependencyTests` checks explicit project/source copies and shared compiler `AdditionalFiles` from `Directory.Build.props` before publish. Docker builds must include the reviewed persistence manifest; separate restore/build stages keep the modular project graph below filesystem overlay mount limits without broadening source copies.
- `ProjectFileConventionTests` keeps unconditional `ProjectReference` items in one `ItemGroup`, rejects empty `ItemGroup` elements, and requires `PackageReference`, `ProjectReference`, and `FrameworkReference` items to use separate groups, including conditional groups. `PropertyGroup` and `ItemGroup` use multiline layout with two-space indentation and one blank line between adjacent groups.
- `SolutionModuleFolderTests` rejects empty solution-folder subtrees, duplicate folders/projects and missing project files; keeps module tests under `/Modules/<Owner>/tests/` and service tests under `/Services/<Owner>/Tests/`; and prevents redundant `Application/Core` and `Tests/Core` wrappers. Physical test directories alone do not provide solution grouping: each test project must be listed inside the corresponding solution folder. Folders with content in descendants (including solution files) and meaningful single-child groups remain valid.

## Rules

- RetiredErrorFacadeTests also rejects WeightEntry/WaistEntry/Exercise central facades and BodyMetrics/Exercises owner exports. Exact contract and invariant date tests live in the existing owner application suites.

- UsersIdentityContractOwnershipTests separates Users semantic contracts from
  aggregate repository ports, protects Identity's one-way dependency on Users
  Contracts, and retains only the explicit central resolver/SSO seams. Central
  contract features may use Common or Abstractions purpose folders; source-file
  placement remains independently enforced.

- `ModuleErrorOwnershipTests` keeps DailyAdvices, Dietologist, Fasting, Hydration and Meals error factories in their existing owner Abstractions. `RetiredErrorFacadeTests` rejects central DailyAdvice/Fasting/HydrationEntry declarations and owner exports; their exact error contract tests live in their modules. All feature facades, including Dietologist/Meals/Billing/Lesson, are retired. Positive owner guards and the exact five-reference central matrix prevent regression; literal contract tests live in owner suites. Do not restore reverse central references.

- `FavoritesContractOwnershipTests` protects the explicit owner-port/error/source-model files and public read-service/projection files in separate Favorites projects, rejects central duplicates and aggregate/repository types in consumer contracts, and keeps Meals' source-reader dependency one-way.

- `OutboxReplayOwnershipTests` rejects concrete stream types/names in the common
  replay coordinator and saving/transactions in its module-owned stream adapters.
  Keep the same scoped context, explicit tie ordering and email replay prohibition.

- `UsersAdministrationReaderOwnershipTests` keeps both administrative read aliases
  and focused SQL tests in Users, while Users tracked lookup/Google/write ports
  and Users security-state reader retain their separate responsibilities.

- `UsersSecurityReaderOwnershipTests` protects the Users-owned security-state
  reader and focused provider tests, existing host composition, and separation
  from the Users repository aliases. No production graph edge changes.

- `UsersRepositoryOwnershipTests` requires the tracked repository and focused
  provider tests in Users, rejects the old central helper, and protects caller-owned
  SaveChanges/transactions. Existing reader guards preserve separate responsibilities.

- `IdentityAuthenticationOwnershipTests` protects module-owned JWT/password-hash
  implementations/tests, direct crypto package ownership and explicit registration
  in all three hosts; shared JwtOptions remain central. It also protects ordinary
  SSO service/test ownership and keeps the shared in-memory store registration central.

- `DietologistAuditOwnershipTests` protects module-owned collaboration audit rules
  and focused tests. Central persistence resolves EF's interceptor port, never the
  Dietologist implementation; behavior/order/lifetime and PostgreSQL rollback are
  tested at the module/shared integration boundaries.

- `ModuleOutboxOwnershipTests` protects Images/Gamification technical records and
  mappings in their PersistenceModel projects; the dependency matrix permits the
  shared Outbox.Abstractions edge, not a context-to-adapter dependency.

- `AdminModuleExtractionTests` distinguishes Admin's role-audit read projection
  from Users' role-audit entity ownership; require the module adapter and focused
  PostgreSQL tests, and prevent the old central helper from returning.

- `IdentityPersistenceOwnershipTests` protects login-event and authentication replay adapters and their focused tests. Keep the login-event bulk deletion exception explicit.
  Its Telegram cases also protect module-owned replay guard/model/configuration
  and the focused provider tests extracted from the mixed Dietologist class.
- Shared-library and development-tool test projects belong physically under `Shared/tests/` and `Tooling/tests/`, respectively, and in matching solution folders. `SolutionModuleFolderTests` also verifies their central test-settings imports; do not duplicate runner or build defaults.
- Prefer Roslyn-based checks for C# syntax over regex when inspecting declarations.
- Prefer `SourceScanner`, `ProjectReferenceReader`, `ArchitectureTestPaths`, and `CSharpSyntaxReader` over ad-hoc filesystem parsing.
- Keep failures actionable: output relative file paths and line numbers when possible.
- Do not add broad string bans without considering false positives in comments, generated code, or migrations.
- If an architecture boundary changes intentionally, update both the test and the relevant `AGENTS.md`.

## Commands
- Run: `dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj`

ModuleAggregateIsolationTests rejects foreign aggregate fields and EF navigations,
verifies the legacy Images ID-only contract exception, and checks that the relational
model needs no migration. ModuleDependencyGraphTests requires zero combined API/
service-contract cycles. PersistenceCapabilityTests reconciles the compiler exception
file with the reviewed inventory; a passing analyzer alone does not review raw SQL.

Images.Service.Contracts is the aggregate-free Id/Url access API; the combined graph includes Service.Contracts edges. Scalar mappings remain migration-aligned; ADR 0032 intentionally changes the six image FKs to Restrict.

RuntimeModuleBoundaryTests reconciles consumer-owned interfaces with foreign implementation owners and conservative parameter-type consumers in runtime-module-boundaries.json. The transaction field is reviewed policy; provider tests establish actual transaction behavior. This inventory complements, and does not weaken, the acyclic Application reference graph.

AI persistence boundary pilot: AI-owned entity configurations remain in its PersistenceModel; only its four foreign User/ImageAsset relationships are composed centrally by AiCrossModuleRelationships after module registrations. ScalarPersistenceBoundaryTests rejects foreign Domain assembly references in the compiled AI model. The exact project matrix and ModuleAggregateIsolationTests protect direct references and unchanged relational schema. See docs/ai/ai-persistence-boundary.md.

Use `./scripts/Format-ProjectFiles.ps1` to format project groups and sort references (ascending leading ../ count, then project file name and full Include tie-breaker (ordinal) for ProjectReference; package ids for PackageReference). `-Check` is read-only and exits nonzero on drift; `-Path` accepts selected projects. `ProjectFiles_MatchAutomaticFormatter` runs this check, requiring PowerShell 7 and Git. Conditional items, expressions, comments, duplicate includes, and Update/Remove entries delimit sorting runs; metadata stays attached.

Hydration, RecentItems, Exercises and WeeklyGoals use the same scalar persistence boundary as AI: owned mappings stay local, typed User Cascade FKs live under Persistence/Composition and are installed after module registrations. ScalarPersistenceBoundaryTests and the exact matrix prohibit foreign Domain dependencies in these nine models. Preserve schema and lifecycle behavior; see docs/ai/scalar-persistence-boundaries.md.

Images, Cycles, BodyMetrics and Wearables also use scalar persistence boundaries. Their six User Cascade FKs live in typed central composers; preserve owned mappings, user isolation and schema. Central Infrastructure references Wearables.Domain directly for its two entity mappings.

ScalarPersistenceBoundaryTests now covers thirteen models, including ContentReports, Lessons, Gamification and Notifications. Preserve their five User Cascade FKs centrally and enforce snapshot equivalence through ModuleAggregateIsolationTests.

ScalarPersistenceBoundaryTests includes RecipeCommunity. Billing/Fasting folder ownership checks allow only their exact central CrossModuleRelationships files as composition exceptions; do not broaden this to arbitrary Infrastructure implementations.

Favorites and MealPlanning extend scalar model protection to twenty-two assemblies. Central typed composers preserve six Favorites Cascade FKs and four MealPlanning relationships: optional MealPlan User Cascade, MealPlanMeal Recipe Restrict, ShoppingList User Cascade, and optional ShoppingListItem Product SetNull. Same-owner mappings, indexes, converters and source provenance stay local. Central Infrastructure references Products.Domain explicitly; no schema or API change is intended.

Products extends the scalar persistence boundary to twenty-three models. Its two foreign FKs live in central ProductsCrossModuleRelationships: optional ImageAsset ClientNoAction and the unchanged conventional User relationship. The owner model uses ID-only Images.Contracts and Users.Domain.Contracts. UsdaFdcId is an indexed external identifier, validated by the USDA owner; it has no FK to the incomplete local reference catalog (ADR 0053). Preserve indexes, converters, xmin and ADR 0032 image integrity. Runtime reference-table writes remain forbidden.

Recipes and Meals extend scalar persistence protection to twenty-five models. Their ten foreign FKs live in RecipesCrossModuleRelationships and MealsCrossModuleRelationships; all optionality and delete policies remain unchanged, including four image ClientNoAction mappings. Owned nested Recipe Restrict and Meal/Ai cascades stay local. Recognition receipts retain their User Cascade FK and deliberately have no Meal FK. The models consume direct ID contracts; existing central Domain references suffice. No module PersistenceModel retains a foreign Domain project reference.

RoleAndQualityBoundaryTests protects the narrow Products FoodQuality dependency set and prevents the seven Application-to-foreign-Domain links from returning. RetiredDomainAssemblyTests verifies the sole RoleNames and quality type owners. Constants require source/project checks because const inlining hides references in compiled consumers.

AdminScalarBoundaryTests protects the narrow Billing, ContentReports and Gamification scalar owners, their exact exported types, and the removed Admin/ContentReports aggregate dependencies.

ApplicationDomainBoundaryTests prevents foreign aggregate Domain project references from all module Application projects. Cycle scalar ownership tests protect the eleven dependency-free exported enums and aggregate-free consumer Contracts.

Narrow consumer closure and foreign internal-port guards also cover Favorites,
RecentItems, Billing and Dietologist. Favorites source ports/models belong to
Contracts alongside its public read projections; repository models stay internal.

ModuleContextFactoryBoundaryTests protects the nine factory-only adapters (DailyAdvices, ContentReports, Favorites, Exercises, RecipeCommunity, Fasting, Usda, Marketing, Lessons) from both direct and transitive central Infrastructure dependencies. Keep their direct factory contract reference and host-coordinated unit of work.

WeeklyGoals joins the adapters without a central Infrastructure dependency. Coordinated transaction calls and live transaction access stay fingerprint-reviewed in the capability inventory and FD0016 (including method groups). The shared EfModuleTransactionCoordinator replaces WeeklyGoals in the save/transaction allowlists.

RepositoryFileDiscovery prunes build/cache/package directories before recursive descent. SourceScanner retains generated C# filtering; ProjectReferenceReader retains production/test and Wiki-tool classification. Discovery still includes unlisted projects and nested module tests; do not replace physical discovery with the solution list or filter after walking artifact worktrees.

ADR 0041 owner requests preserve read projections. Users request namespaces explicitly include Users; Billing's RecordPremiumConversion request belongs to Marketing, and the manifest records Billing -> Marketing without a reverse edge. Query handler guards remain in force for owner aggregate reads.

ProjectFileConventionTests also uses RepositoryFileDiscovery to prune generated/package folders before descent, retaining its existing per-rule Wiki exclusions. ModuleContextFactoryBoundaryTests rejects concrete shared-context and SharedTransactionBoundary references in Users cleanup and Dietologist audit. Users Infrastructure has no central Infrastructure project reference.

Shared outbox claiming, processing, policy, options and telemetry now belong to `Shared/FoodDiary.Outbox.Infrastructure` (see its AGENTS.md). Images, Notifications and Gamification Infrastructure reference that narrow runtime, never central Infrastructure, including transitively. Central Infrastructure retains replay coordination and the email adapter. The runtime checks `IModuleScopeGuard` on coordinated contexts; owner callbacks and dedicated-context clean-entry checks remain in force.

Ai and Identity complete the transitive central-Infrastructure exclusion. Identity infrastructure, internal ports and persistence-model project namespaces are canonical; their physical nesting exceptions are removed. Shared JwtOptions is owned by Authentication.Contracts.

NamespaceConventionTests discovers all physical C# projects, rejects RootNamespace overrides and IDE0130 suppressions, and checks canonical project/folder namespaces. CompilerVisibleProperty exposes the default RootNamespace and ProjectDir globally; no project reference is needed to share a namespace.
