---
id: generated.module.feature-rollouts
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# FeatureRollouts

## Graph

- Origin: extracted-project
- Extracted project: `Modules/FeatureRollouts/Application/FoodDiary.Modules.FeatureRollouts.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: WeeklyCheckIn
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| FeatureRollouts | `Users.Contracts` | `Modules/FeatureRollouts/Application/Commands/SetAdminTester/SetAdminTesterCommandHandler.cs:5` |
| FeatureRollouts | `Users.Domain.Contracts` | `Modules/FeatureRollouts/Application/Commands/SetAdminTester/SetAdminTesterCommandHandler.cs:7` |
| WeeklyCheckIn | `FeatureRollouts.Contracts` | `Modules/WeeklyCheckIn/Application/DependencyInjection.cs:7` |

## Source Areas

- `Modules/FeatureRollouts/Application`
- `Modules/FeatureRollouts/Application.Abstractions`
- `Modules/FeatureRollouts/Contracts`
- `Modules/FeatureRollouts/Domain`
- `Modules/FeatureRollouts/Infrastructure`
- `Modules/FeatureRollouts/PersistenceModel`
- `Modules/FeatureRollouts/Presentation`

## HTTP Surface

### AdminFeaturesController

Source: `Modules/FeatureRollouts/Presentation/Controllers/AdminFeaturesController.cs`

- `GET /api/v{version:apiVersion}/admin/features`
- `PUT /api/v{version:apiVersion}/admin/features/{key}`
- `GET /api/v{version:apiVersion}/admin/users/{id:guid}/tester`
- `PUT /api/v{version:apiVersion}/admin/users/{id:guid}/tester`

### FeaturesController

Source: `Modules/FeatureRollouts/Presentation/Controllers/FeaturesController.cs`

- `GET /api/v{version:apiVersion}/features`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: FeatureRollout, FeatureTester
- Public contract files: 6
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 6
- Interfaces: 2
- DTO/read-model/projection types: 0
- Enums: 0
- Exported repository-shaped contracts: 0
- Contracts referencing domain entities: 0
- `class FeatureErrors`
- `interface IFeatureRolloutReader`
- `interface IFeatureRolloutWriter`
- `record FeatureDefinition`
- `record FeatureRolloutSnapshot`
- `record GetEnabledFeaturesQuery`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 3 of 3 matching test files across 3 layers.
- [application] `Modules/FeatureRollouts/tests/FoodDiary.Modules.FeatureRollouts.Application.Tests/FeatureCatalogTests.cs`
- [integration] `Modules/FeatureRollouts/tests/FoodDiary.Modules.FeatureRollouts.Infrastructure.IntegrationTests/Integration/FeatureRolloutIntegrationTests.cs`
- [presentation] `Modules/FeatureRollouts/tests/FoodDiary.Modules.FeatureRollouts.Presentation.Tests/FeatureAuthorizationHandlerTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
