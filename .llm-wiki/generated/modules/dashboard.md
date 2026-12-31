---
id: generated.module.dashboard
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Dashboard

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Dashboard/Application/FoodDiary.Modules.Dashboard.Application.csproj`
- Business-module dependencies: BodyMetrics, Cycles, DailyAdvices, Dietologist, Exercises, Fasting, Hydration, Meals, Tdee, Users
- Abstraction-contract dependencies: BodyMetrics, Cycles, DailyAdvices, Dietologist, Exercises, Fasting, Hydration, Meals, Tdee, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Dashboard | `BodyMetrics.Contracts` | `Modules/Dashboard/Application/Services/DashboardBodyMapper.cs:3` |
| Dashboard | `Cycles.Contracts` | `Modules/Dashboard/Application/Services/DashboardCycleProjection.cs:1` |
| Dashboard | `DailyAdvices.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:15` |
| Dashboard | `Dietologist.Contracts` | `Modules/Dashboard/Application/Queries/GetDietologistClientDashboard/DietologistDashboardProjection.cs:2` |
| Dashboard | `Exercises.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:2` |
| Dashboard | `Fasting.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:5` |
| Dashboard | `Hydration.Contracts` | `Modules/Dashboard/Application/Queries/GetDietologistClientDashboard/DietologistDashboardProjection.cs:3` |
| Dashboard | `Meals.Contracts` | `Modules/Dashboard/Application/Services/DashboardStatisticsReadService.cs:3` |
| Dashboard | `Meals.Service.Contracts` | `Modules/Dashboard/Application/Services/DashboardMealsMapper.cs:3` |
| Dashboard | `Tdee.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:19` |
| Dashboard | `Users.Contracts` | `Modules/Dashboard/Application/Services/DashboardSnapshotBuilder.cs:12` |
| Dashboard | `Users.Domain.Contracts` | `Modules/Dashboard/Application/Common/IDashboardUserContextService.cs:4` |

## Source Areas

- `Modules/Dashboard/Application`
- `Modules/Dashboard/Application.Abstractions`
- `Modules/Dashboard/Contracts`
- `Modules/Dashboard/Presentation`

## HTTP Surface

### DashboardController

Source: `Modules/Dashboard/Presentation/Controllers/DashboardController.cs`

- `GET /api/v{version:apiVersion}/dashboard`
- `GET /api/v{version:apiVersion}/dashboard/advice`
- `POST /api/v{version:apiVersion}/dashboard/test-email`

## Boundary Health

- Role: read-composer
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: not yet enumerated
- Public contract files: 34
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 34
- Interfaces: 5
- DTO/read-model/projection types: 26
- Enums: 0
- Exported repository-shaped contracts: 0
- Contracts referencing domain entities: 0
- `interface IDashboardBodyReadService`
- `interface IDashboardMealsReadService`
- `interface IDashboardPeriodMetricsReadService`
- `interface IDashboardReadService`
- `interface IDashboardStatisticsReadService`
- `record DailyCaloriesModel`
- `record DashboardBodyReadModel`
- `record DashboardCalendarRange`
- `record DashboardComparisonDayModel`
- `record DashboardComparisonModel`
- `record DashboardHydrationEntryModel`
- `record DashboardHydrationHistoryModel`
- `record DashboardMealAiItemReadModel`
- `record DashboardMealAiSessionReadModel`
- `record DashboardMealItemReadModel`
- `record DashboardMealReadModel`
- `record DashboardMealsModel`
- `record DashboardMealsReadModel`
- `record DashboardPeriodMetricModel`
- `record DashboardPeriodMetricsModel`
- `record DashboardReadModel`
- `record DashboardReadSections`
- `record DashboardSnapshotModel`
- `record DashboardStatisticsBucketReadModel`
- `record DashboardStatisticsModel`
- `record DashboardWaistModel`
- `record DashboardWaistPointReadModel`
- `record DashboardWaistSummaryReadModel`
- `record DashboardWeightModel`
- `record DashboardWeightPointReadModel`
- ... 4 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 25 of 25 matching test files across 5 layers.
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DashboardCancellationIntegrationTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/ApplicationDependencyInjectionTests.cs`
- [presentation] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Presentation.Tests/DashboardControllerTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/Dashboard/DashboardBodyReadServiceTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/DashboardModuleExtractionTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DashboardGoalHistoryIntegrationTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/ComposedDashboardReadServiceTests.cs`
- [presentation] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Presentation.Tests/DashboardHttpMappingsTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/Dashboard/DashboardMealsReadServiceTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DashboardQueryBudgetIntegrationTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardCalendarTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/Dashboard/DashboardPeriodMetricsReadServiceTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DashboardTimeZoneIntegrationTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardComparisonTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Persistence/Dashboard/DashboardStatisticsReadServiceTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardCompositionTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/DashboardBodyReadServiceIntegrationTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardCycleProjectionTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/DashboardPeriodMetricsReadServiceIntegrationTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardFeatureTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardGoalHistoryTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardReadBoundaryTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardSnapshotBuilderTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/DashboardValidatorTests.cs`
- [application] `Modules/Dashboard/tests/FoodDiary.Modules.Dashboard.Application.Tests/Time/UtcDateNormalizerTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
