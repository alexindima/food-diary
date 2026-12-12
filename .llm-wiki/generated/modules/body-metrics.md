---
id: generated.module.body-metrics
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# BodyMetrics

## Graph

- Origin: extracted-project
- Extracted project: `Modules/BodyMetrics/Application/FoodDiary.Modules.BodyMetrics.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Admin, Dashboard, Statistics, Tdee, WeeklyCheckIn
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| BodyMetrics | `Users.Contracts` | `Modules/BodyMetrics/Application/WaistEntries/Commands/CreateWaistEntry/CreateWaistEntryCommandHandler.cs:2` |
| BodyMetrics | `Users.Domain.Contracts` | `Modules/BodyMetrics/Application/WaistEntries/Commands/CreateWaistEntry/CreateWaistEntryCommandHandler.cs:3` |
| Admin | `BodyMetrics.Contracts` | `Modules/Admin/Application/Queries/GetAdminUser/GetAdminUserQueryHandler.cs:12` |
| Dashboard | `BodyMetrics.Contracts` | `Modules/Dashboard/Application/Services/DashboardBodyMapper.cs:3` |
| Statistics | `BodyMetrics.Contracts` | `Modules/Statistics/Application/Models/StatisticsSummaryModel.cs:1` |
| Tdee | `BodyMetrics.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:11` |
| WeeklyCheckIn | `BodyMetrics.Contracts` | `Modules/WeeklyCheckIn/Application/Queries/GetWeeklyCheckIn/GetWeeklyCheckInQueryHandler.cs:6` |

## Source Areas

- `Modules/BodyMetrics/Application`
- `Modules/BodyMetrics/Application.Abstractions`
- `Modules/BodyMetrics/Contracts`
- `Modules/BodyMetrics/PersistenceModel`
- `Modules/BodyMetrics/Presentation`

## HTTP Surface

### WaistEntriesController

Source: `Modules/BodyMetrics/Presentation/Features/WaistEntries/WaistEntriesController.cs`

- `GET /api/v{version:apiVersion}/waist-entries`
- `GET /api/v{version:apiVersion}/waist-entries/latest`
- `GET /api/v{version:apiVersion}/waist-entries/summary`
- `GET /api/v{version:apiVersion}/waist-entries/page-summary`
- `POST /api/v{version:apiVersion}/waist-entries`
- `PUT /api/v{version:apiVersion}/waist-entries/{id:guid}`
- `DELETE /api/v{version:apiVersion}/waist-entries/{id:guid}`

### WeightEntriesController

Source: `Modules/BodyMetrics/Presentation/Features/WeightEntries/WeightEntriesController.cs`

- `GET /api/v{version:apiVersion}/weight-entries`
- `GET /api/v{version:apiVersion}/weight-entries/latest`
- `GET /api/v{version:apiVersion}/weight-entries/summary`
- `GET /api/v{version:apiVersion}/weight-entries/page-summary`
- `POST /api/v{version:apiVersion}/weight-entries`
- `PUT /api/v{version:apiVersion}/weight-entries/{id:guid}`
- `DELETE /api/v{version:apiVersion}/weight-entries/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: WaistEntry, WeightEntry
- Public contract files: 18
- Observed external consumer groups: 8
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 18
- Interfaces: 4
- DTO/read-model/projection types: 6
- Enums: 0
- Exported repository-shaped contracts: 4
- Contracts referencing domain entities: 2
- `IWaistEntryWriteRepository` references `WaistEntry` in `Modules/BodyMetrics/Application.Abstractions/WaistEntries/Common/IWaistEntryWriteRepository.cs`
- `IWeightEntryWriteRepository` references `WeightEntry` in `Modules/BodyMetrics/Application.Abstractions/WeightEntries/Common/IWeightEntryWriteRepository.cs`
- `class WaistEntryErrors`
- `class WeightEntryErrors`
- `interface IWaistEntryReadModelRepository`
- `interface IWaistEntryWriteRepository`
- `interface IWeightEntryReadModelRepository`
- `interface IWeightEntryWriteRepository`
- `record ReadLatestWaistEntryQuery`
- `record ReadLatestWeightEntryQuery`
- `record ReadWaistEntriesQuery`
- `record ReadWaistSummariesQuery`
- `record ReadWeightEntriesQuery`
- `record ReadWeightSummariesQuery`
- `record WaistEntryModel`
- `record WaistEntryReadModel`
- `record WaistEntrySummaryModel`
- `record WeightEntryModel`
- `record WeightEntryReadModel`
- `record WeightEntrySummaryModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 20 of 20 matching test files across 5 layers.
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/HistoryPageSummaryHandlerTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/BodyMetricsIdConversionTests.cs`
- [presentation] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Presentation.Tests/WaistEntryHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/BodyMetricsConcurrencyIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/BodyMetricsModuleExtractionTests.cs`
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/MeasurementDayCommandTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/Domain/MeasurementDayCopyTests.cs`
- [presentation] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Presentation.Tests/WeightEntryHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/BodyMetricsMeasurementDayIntegrationTests.cs`
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/MeasurementErrorContractTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/Domain/MeasurementDayTests.cs`
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/WaistEntries/WaistEntriesFeatureTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/Domain/TypedMeasuredValueTests.cs`
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/WaistEntries/WaistEntriesValidatorTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/Domain/TypedMeasurementDayTests.cs`
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/WeightEntries/WeightEntriesFeatureTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/Domain/WaistEntryInvariantTests.cs`
- [application] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Application.Tests/WeightEntries/WeightEntriesValidatorTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/Domain/WeightEntryInvariantTests.cs`
- [domain] `Modules/BodyMetrics/tests/FoodDiary.Modules.BodyMetrics.Domain.Tests/IdentifierCopyContractTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
