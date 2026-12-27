---
id: generated.module.tdee
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Tdee

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Tdee/Application/FoodDiary.Modules.Tdee.Application.csproj`
- Business-module dependencies: BodyMetrics, Exercises, Meals, Users
- Abstraction-contract dependencies: BodyMetrics, Exercises, Meals, Users
- Business-module consumers: Dashboard
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Tdee | `BodyMetrics.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:13` |
| Tdee | `Exercises.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:11` |
| Tdee | `Meals.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:15` |
| Tdee | `Users.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:6` |
| Tdee | `Users.Domain.Contracts` | `Modules/Tdee/Application/Common/CalculationDesiredWeight.cs:1` |
| Dashboard | `Tdee.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:18` |

## Source Areas

- `Modules/Tdee/Application`
- `Modules/Tdee/Contracts`
- `Modules/Tdee/Presentation`

## HTTP Surface

### TdeeController

Source: `Modules/Tdee/Presentation/Controllers/TdeeController.cs`

- `GET /api/v{version:apiVersion}/tdee`

## Boundary Health

- Role: read-composer
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: not yet enumerated
- Public contract files: 6
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 6
- Interfaces: 0
- DTO/read-model/projection types: 2
- Enums: 1
- Exported repository-shaped contracts: 0
- Contracts referencing domain entities: 0
- `enum TdeeConfidence`
- `record GetTdeeInsightQuery`
- `record TdeeInsightModel`
- `record TdeeMeasurementSnapshot`
- `record TdeeTrackingModel`
- `record struct TdeeWeightSample`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 7 of 7 matching test files across 3 layers.
- [application] `Modules/Tdee/tests/FoodDiary.Modules.Tdee.Application.Tests/CalculationWeightBoundaryTests.cs`
- [presentation] `Modules/Tdee/tests/FoodDiary.Modules.Tdee.Presentation.Tests/TdeeControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/TdeeModuleExtractionTests.cs`
- [application] `Modules/Tdee/tests/FoodDiary.Modules.Tdee.Application.Tests/TdeeCalculatorTests.cs`
- [presentation] `Modules/Tdee/tests/FoodDiary.Modules.Tdee.Presentation.Tests/TdeeHttpMappingsTests.cs`
- [application] `Modules/Tdee/tests/FoodDiary.Modules.Tdee.Application.Tests/TdeeFeatureTests.cs`
- [application] `Modules/Tdee/tests/FoodDiary.Modules.Tdee.Application.Tests/TdeeValidatorTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
