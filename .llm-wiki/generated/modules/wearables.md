---
id: generated.module.wearables
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Wearables

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Wearables/Application/FoodDiary.Modules.Wearables.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Wearables | `Users.Contracts` | `Modules/Wearables/Application/Commands/SyncWearableData/SyncWearableDataCommandHandler.cs:5` |
| Wearables | `Users.Domain.Contracts` | `Modules/Wearables/Application/Commands/ConnectWearable/ConnectWearableCommandHandler.cs:9` |

## Source Areas

- `Modules/Wearables/Application`
- `Modules/Wearables/Application.Abstractions`
- `Modules/Wearables/Infrastructure/Providers`
- `Modules/Wearables/PersistenceModel`
- `Modules/Wearables/Presentation`

## HTTP Surface

### WearablesController

Source: `Modules/Wearables/Presentation/Controllers/WearablesController.cs`

- `GET /api/v{version:apiVersion}/wearables/connections`
- `GET /api/v{version:apiVersion}/wearables/{provider}/auth-url`
- `POST /api/v{version:apiVersion}/wearables/{provider}/connect`
- `DELETE /api/v{version:apiVersion}/wearables/{provider}/disconnect`
- `POST /api/v{version:apiVersion}/wearables/{provider}/sync`
- `GET /api/v{version:apiVersion}/wearables/daily-summary`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: assembly-isolated
- Declared owned entities: WearableConnection, WearableSyncEntry
- Public contract files: 18
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 18
- Interfaces: 11
- DTO/read-model/projection types: 3
- Enums: 0
- Exported repository-shaped contracts: 7
- Contracts referencing domain entities: 4
- `IWearableConnectionReadRepository` references `WearableConnection` in `Modules/Wearables/Application.Abstractions/Common/IWearableConnectionReadRepository.cs`
- `IWearableConnectionWriteRepository` references `WearableConnection` in `Modules/Wearables/Application.Abstractions/Common/IWearableConnectionWriteRepository.cs`
- `IWearableSyncReadRepository` references `WearableSyncEntry` in `Modules/Wearables/Application.Abstractions/Common/IWearableSyncReadRepository.cs`
- `IWearableSyncWriteRepository` references `WearableSyncEntry` in `Modules/Wearables/Application.Abstractions/Common/IWearableSyncWriteRepository.cs`
- `class WearableErrors`
- `class WearableInputLimits`
- `interface IWearableClient`
- `interface IWearableConnectionReadRepository`
- `interface IWearableConnectionRepository`
- `interface IWearableConnectionWriteRepository`
- `interface IWearableOAuthStateService`
- `interface IWearableSyncReadModelRepository`
- `interface IWearableSyncReadRepository`
- `interface IWearableSyncRepository`
- `interface IWearableSyncWriteRepository`
- `interface IWearableTokenProtector`
- `interface IWearableTransactionRunner`
- `record WearableConnectionModel`
- `record WearableDailySummaryModel`
- `record WearableDataPoint`
- `record WearableSyncEntryReadModel`
- `record WearableTokenResult`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 23 of 23 matching test files across 6 layers.
- [application] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Domain.Tests/IdentifierCopyContractTests.cs`
- [integration] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.IntegrationTests/WearableRetryIntegrationTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/Authentication/WearableOAuthStateServiceTests.cs`
- [presentation] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Presentation.Tests/WearableHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/WearablesModuleBoundaryTests.cs`
- [application] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Application.Tests/WearableDateValidatorTests.cs`
- [domain] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Domain.Tests/WearableConnectionStorageTests.cs`
- [integration] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.IntegrationTests/WearableTransactionRunnerIntegrationTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/Integrations/ProviderOptionsTests.cs`
- [presentation] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Presentation.Tests/WearablesControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/WearablesModuleExtractionTests.cs`
- [application] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Application.Tests/WearablesFeatureTests.ConnectionLifecycle.cs`
- [domain] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Domain.Tests/WearableIdConversionTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/Integrations/ProviderRegistrationTests.cs`
- [application] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Application.Tests/WearablesFeatureTests.cs`
- [domain] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Domain.Tests/WearableInvariantTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/Integrations/WearableClientTests.cs`
- [domain] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Domain.Tests/WearableReadingTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/LegacyTokenUpgradeTests.cs`
- [domain] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Domain.Tests/WearableSyncEntryValidationTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [infrastructure] `Modules/Wearables/tests/FoodDiary.Modules.Wearables.Infrastructure.Tests/Services/WearableTokenProtectorTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
