---
id: generated.module.exercises
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Exercises

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Exercises/Application/FoodDiary.Modules.Exercises.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Dashboard, Tdee
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Exercises | `Users.Contracts` | `Modules/Exercises/Application/Commands/CreateExerciseEntry/CreateExerciseEntryCommandHandler.cs:8` |
| Exercises | `Users.Domain.Contracts` | `Modules/Exercises/Application/Commands/CreateExerciseEntry/CreateExerciseEntryCommandHandler.cs:11` |
| Dashboard | `Exercises.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:2` |
| Tdee | `Exercises.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:10` |

## Source Areas

- `Modules/Exercises/Application`
- `Modules/Exercises/Application.Abstractions`
- `Modules/Exercises/Contracts`
- `Modules/Exercises/Domain`
- `Modules/Exercises/Infrastructure`
- `Modules/Exercises/PersistenceModel`
- `Modules/Exercises/Presentation`

## HTTP Surface

### ExercisesController

Source: `Modules/Exercises/Presentation/Controllers/ExercisesController.cs`

- `GET /api/v{version:apiVersion}/exercises`
- `POST /api/v{version:apiVersion}/exercises`
- `PUT /api/v{version:apiVersion}/exercises/{id:guid}`
- `DELETE /api/v{version:apiVersion}/exercises/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: ExerciseEntry
- Public contract files: 9
- Observed external consumer groups: 5
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 9
- Interfaces: 4
- DTO/read-model/projection types: 2
- Enums: 0
- Exported repository-shaped contracts: 4
- Contracts referencing domain entities: 2
- `IExerciseEntryReadRepository` references `ExerciseEntry` in `Modules/Exercises/Application.Abstractions/Common/IExerciseEntryReadRepository.cs`
- `IExerciseEntryWriteRepository` references `ExerciseEntry` in `Modules/Exercises/Application.Abstractions/Common/IExerciseEntryWriteRepository.cs`
- `class ExerciseErrors`
- `interface IExerciseEntryReadModelRepository`
- `interface IExerciseEntryReadRepository`
- `interface IExerciseEntryRepository`
- `interface IExerciseEntryWriteRepository`
- `record ExerciseEntryModel`
- `record ExerciseEntryReadModel`
- `record ReadExerciseCaloriesQuery`
- `record ReadExerciseEntriesQuery`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 12 of 12 matching test files across 4 layers.
- [application] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Application.Tests/ExerciseEntryInputValidationCoverageTests.cs`
- [domain] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Domain.Tests/ExerciseEntryInvariantTests.cs`
- [presentation] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Presentation.Tests/ExerciseHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ExercisesModuleExtractionTests.cs`
- [application] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Application.Tests/ExerciseErrorContractTests.cs`
- [domain] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Domain.Tests/ExerciseTrackingInvariantTests.cs`
- [presentation] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Presentation.Tests/ExercisesControllerTests.cs`
- [application] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Application.Tests/ExercisesFeatureTests.cs`
- [domain] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Domain.Tests/ExerciseValueTests.cs`
- [application] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Application.Tests/ExercisesValidatorTests.cs`
- [domain] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Domain.Tests/ExercisesIdConversionTests.cs`
- [domain] `Modules/Exercises/tests/FoodDiary.Modules.Exercises.Domain.Tests/IdentifierCopyContractTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
