---
id: generated.module.weekly-check-in
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# WeeklyCheckIn

## Graph

- Origin: extracted-project
- Extracted project: `Modules/WeeklyCheckIn/Application/FoodDiary.Modules.WeeklyCheckIn.Application.csproj`
- Business-module dependencies: Ai, BodyMetrics, Hydration, Meals, Notifications, Users
- Abstraction-contract dependencies: Ai, BodyMetrics, Hydration, Meals, Notifications, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| WeeklyCheckIn | `Ai.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/PrepareWeeklyReport/PrepareWeeklyReportCommandHandler.cs:2` |
| WeeklyCheckIn | `BodyMetrics.Contracts` | `Modules/WeeklyCheckIn/Application/Queries/GetWeeklyCheckIn/GetWeeklyCheckInQueryHandler.cs:6` |
| WeeklyCheckIn | `Hydration.Contracts` | `Modules/WeeklyCheckIn/Application/Queries/GetWeeklyCheckIn/GetWeeklyCheckInQueryHandler.cs:3` |
| WeeklyCheckIn | `Meals.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/PrepareWeeklyReport/PrepareWeeklyReportCommandHandler.cs:4` |
| WeeklyCheckIn | `Notifications.Contracts` | `Modules/WeeklyCheckIn/Application/DependencyInjection.cs:10` |
| WeeklyCheckIn | `Users.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/DeleteWeeklyAnalysis/DeleteWeeklyAnalysisCommandHandler.cs:4` |
| WeeklyCheckIn | `Users.Domain.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/DeleteWeeklyAnalysis/DeleteWeeklyAnalysisCommandHandler.cs:5` |

## Source Areas

- `Modules/WeeklyCheckIn/Application`
- `Modules/WeeklyCheckIn/Application.Abstractions`
- `Modules/WeeklyCheckIn/PersistenceModel`
- `Modules/WeeklyCheckIn/Presentation`

## HTTP Surface

### WeeklyCheckInController

Source: `Modules/WeeklyCheckIn/Presentation/Controllers/WeeklyCheckInController.cs`

- `GET /api/v{version:apiVersion}/weekly-check-in`
- `GET /api/v{version:apiVersion}/weekly-check-in/analyses`
- `GET /api/v{version:apiVersion}/weekly-check-in/analyses/{reportId:guid}`
- `PUT /api/v{version:apiVersion}/weekly-check-in/analyses/{reportId:guid}/viewed`
- `DELETE /api/v{version:apiVersion}/weekly-check-in/analyses/{reportId:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: WeeklyNutritionAnalysis
- Public contract files: 5
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 5
- Interfaces: 2
- DTO/read-model/projection types: 0
- Enums: 0
- Exported repository-shaped contracts: 1
- Contracts referencing domain entities: 3
- `AnalysisMonitoringRow` references `AnalysisKind`, `AnalysisStatus` in `Modules/WeeklyCheckIn/Application.Abstractions/AnalysisMonitoringRow.cs`
- `AnalysisReadRow` references `AnalysisStatus` in `Modules/WeeklyCheckIn/Application.Abstractions/AnalysisReadRow.cs`
- `IWeeklyAnalysisStore` references `WeeklyNutritionAnalysis` in `Modules/WeeklyCheckIn/Application.Abstractions/IWeeklyAnalysisStore.cs`
- `interface IWeeklyAnalysisReader`
- `interface IWeeklyAnalysisStore`
- `record AnalysisClaim`
- `record AnalysisMonitoringRow`
- `record AnalysisReadRow`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 12 of 12 matching test files across 3 layers.
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/AnalysisFactsTests.cs`
- [presentation] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Presentation.Tests/WeeklyCheckInHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/WeeklyCheckInModuleExtractionTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/AnalysisPayloadTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/AnalysisSnapshotTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/InvalidCalendarZoneTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyAnalysisHistoryTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyAnalysisPeriodTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyCheckInCalculatorTests.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyCheckInFeatureTests.DatedProfile.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyCheckInFeatureTests.PeriodBounds.cs`
- [application] `Modules/WeeklyCheckIn/tests/FoodDiary.Modules.WeeklyCheckIn.Application.Tests/WeeklyCheckInFeatureTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
