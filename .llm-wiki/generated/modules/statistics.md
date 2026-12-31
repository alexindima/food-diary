---
id: generated.module.statistics
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Statistics

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Statistics/Application/FoodDiary.Modules.Statistics.Application.csproj`
- Business-module dependencies: BodyMetrics, Hydration, Meals, Users
- Abstraction-contract dependencies: BodyMetrics, Hydration, Meals, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Statistics | `BodyMetrics.Contracts` | `Modules/Statistics/Application/Models/StatisticsSummaryModel.cs:1` |
| Statistics | `Hydration.Contracts` | `Modules/Statistics/Application/Queries/GetDiaryStatistics/GetDiaryStatisticsQueryHandler.cs:3` |
| Statistics | `Meals.Contracts` | `Modules/Statistics/Application/Mappings/StatisticsMappings.cs:1` |
| Statistics | `Users.Contracts` | `Modules/Statistics/Application/Queries/GetDiaryStatistics/GetDiaryStatisticsQueryHandler.cs:9` |
| Statistics | `Users.Domain.Contracts` | `Modules/Statistics/Application/Queries/GetDiaryStatistics/GetDiaryStatisticsQueryHandler.cs:13` |

## Source Areas

- `Modules/Dashboard/Application.Abstractions`
- `Modules/Statistics/Application`
- `Modules/Statistics/Presentation`

## HTTP Surface

### StatisticsController

Source: `Modules/Statistics/Presentation/Controllers/StatisticsController.cs`

- `GET /api/v{version:apiVersion}/statistics`
- `GET /api/v{version:apiVersion}/statistics/summary`
- `GET /api/v{version:apiVersion}/statistics/diary-summary`

## Boundary Health

- Role: read-composer
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: not yet enumerated
- Public contract files: 18
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 18
- Interfaces: 5
- DTO/read-model/projection types: 11
- Enums: 0
- Exported repository-shaped contracts: 0
- Contracts referencing domain entities: 0
- `interface IDashboardBodyReadService`
- `interface IDashboardMealsReadService`
- `interface IDashboardPeriodMetricsReadService`
- `interface IDashboardReadService`
- `interface IDashboardStatisticsReadService`
- `record DashboardBodyReadModel`
- `record DashboardCalendarRange`
- `record DashboardMealAiItemReadModel`
- `record DashboardMealAiSessionReadModel`
- `record DashboardMealItemReadModel`
- `record DashboardMealReadModel`
- `record DashboardMealsReadModel`
- `record DashboardReadModel`
- `record DashboardReadSections`
- `record DashboardWaistPointReadModel`
- `record DashboardWaistSummaryReadModel`
- `record DashboardWeightPointReadModel`
- `record DashboardWeightSummaryReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 14 of 14 matching test files across 4 layers.
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/StatisticsCalendarTransportIntegrationTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/DiaryStatisticsQueryTests.DatedProfile.cs`
- [presentation] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Presentation.Tests/StatisticsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/StatisticsModuleExtractionTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/DiaryStatisticsQueryTests.cs`
- [presentation] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Presentation.Tests/StatisticsHttpMappingsTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/LocalStatisticsCalendarTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/Queries/GetStatisticsQueryValidatorTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/StatisticsCalendarDateTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/StatisticsCalendarZoneTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/StatisticsFeatureTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/StatisticsPeriodGuardTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/StatisticsSummaryFeatureTests.cs`
- [application] `Modules/Statistics/tests/FoodDiary.Modules.Statistics.Application.Tests/UtcDateNormalizerTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
