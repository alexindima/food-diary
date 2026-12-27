---
id: generated.module.hydration
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Hydration

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Hydration/Application/FoodDiary.Modules.Hydration.Application.csproj`
- Business-module dependencies: Gamification, Users
- Abstraction-contract dependencies: Gamification, Users
- Business-module consumers: Dashboard, Statistics, WeeklyCheckIn
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Hydration | `Gamification.Contracts` | `Modules/Hydration/Application/Commands/CreateHydrationEntry/CreateHydrationEntryCommandHandler.cs:7` |
| Hydration | `Users.Contracts` | `Modules/Hydration/Application/Queries/GetHydrationDailyTotal/GetHydrationDailyTotalQueryHandler.cs:3` |
| Hydration | `Users.Domain.Contracts` | `Modules/Hydration/Application/Commands/CreateHydrationEntry/CreateHydrationEntryCommandHandler.cs:14` |
| Dashboard | `Hydration.Contracts` | `Modules/Dashboard/Application/Queries/GetDietologistClientDashboard/DietologistDashboardProjection.cs:3` |
| Statistics | `Hydration.Contracts` | `Modules/Statistics/Application/Queries/GetDiaryStatistics/GetDiaryStatisticsQueryHandler.cs:3` |
| WeeklyCheckIn | `Hydration.Contracts` | `Modules/WeeklyCheckIn/Application/Queries/GetWeeklyCheckIn/GetWeeklyCheckInQueryHandler.cs:3` |

## Source Areas

- `Modules/Hydration/Application`
- `Modules/Hydration/Application.Abstractions`
- `Modules/Hydration/Presentation`

## HTTP Surface

### HydrationEntriesController

Source: `Modules/Hydration/Presentation/Controllers/HydrationEntriesController.cs`

- `GET /api/v{version:apiVersion}/hydrations`
- `GET /api/v{version:apiVersion}/hydrations/daily`
- `POST /api/v{version:apiVersion}/hydrations`
- `PUT /api/v{version:apiVersion}/hydrations/{id:guid}`
- `DELETE /api/v{version:apiVersion}/hydrations/{id:guid}`
- `POST /api/v{version:apiVersion}/hydrations/operations/{operationId:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: HydrationEntry
- Public contract files: 7
- Observed external consumer groups: 5
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 7
- Interfaces: 5
- DTO/read-model/projection types: 1
- Enums: 0
- Exported repository-shaped contracts: 4
- Contracts referencing domain entities: 2
- `IHydrationEntryWriteRepository` references `HydrationEntry` in `Modules/Hydration/Application.Abstractions/Common/IHydrationEntryWriteRepository.cs`
- `IHydrationOperationReceiptRepository` references `HydrationOperationReceipt` in `Modules/Hydration/Application.Abstractions/Common/IHydrationOperationReceiptRepository.cs`
- `class HydrationEntryErrors`
- `interface IHydrationEntryReadModelRepository`
- `interface IHydrationEntryWriteRepository`
- `interface IHydrationIntervalReadModelRepository`
- `interface IHydrationOperationReceiptRepository`
- `interface IHydrationOperationTransactionRunner`
- `record HydrationEntryReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 24 of 24 matching test files across 6 layers.
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/CreateHydrationFromOperationTests.cs`
- [domain] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Domain.Tests/HydrationAmountTests.cs`
- [infrastructure] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/HydrationAmountMappingTests.cs`
- [integration] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/HydrationDbContextIntegrationTests.cs`
- [presentation] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Presentation.Tests/HydrationHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/HydrationModuleExtractionTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/HydrationEntryReadModelTests.cs`
- [domain] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Domain.Tests/HydrationEntryInvariantTests.cs`
- [integration] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/HydrationEntryRepositoryIntegrationTests.cs`
- [infrastructure] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/HydrationTypedAmountPersistenceTests.cs`
- [presentation] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Presentation.Tests/HydrationOperationControllerTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/HydrationErrorContractTests.cs`
- [domain] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Domain.Tests/HydrationEntryTypedAmountTests.cs`
- [integration] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/HydrationIntervalReadServiceIntegrationTests.cs`
- [infrastructure] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/RecentHydrationPersistenceTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/HydrationFeatureTests.cs`
- [domain] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Domain.Tests/HydrationIdConversionTests.cs`
- [integration] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Infrastructure.Tests/HydrationOperationReceiptIntegrationTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/HydrationValidatorTests.cs`
- [domain] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Domain.Tests/HydrationOperationReceiptTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/ReadHydrationTimeBandsTests.cs`
- [domain] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Domain.Tests/IdentifierCopyContractTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/ReadRecentHydrationEntriesTests.cs`
- [application] `Modules/Hydration/tests/FoodDiary.Modules.Hydration.Application.Tests/Time/UtcDateNormalizerTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
