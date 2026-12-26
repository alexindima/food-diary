---
id: generated.module.lessons
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Lessons

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Lessons/Application/FoodDiary.Modules.Lessons.Application.csproj`
- Business-module dependencies: Gamification, Users
- Abstraction-contract dependencies: Gamification, Users
- Business-module consumers: Admin
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Lessons | `Gamification.Contracts` | `Modules/Lessons/Application/Commands/MarkLessonRead/MarkLessonReadCommandHandler.cs:3` |
| Lessons | `Users.Contracts` | `Modules/Lessons/Application/Commands/MarkLessonRead/MarkLessonReadCommandHandler.cs:7` |
| Lessons | `Users.Domain.Contracts` | `Modules/Lessons/Application/Commands/MarkLessonRead/MarkLessonReadCommandHandler.cs:9` |
| Admin | `Lessons.Contracts` | `Modules/Admin/Application/Commands/CreateAdminLesson/CreateAdminLessonCommandHandler.cs:3` |
| Admin | `Lessons.Domain.Contracts` | `Modules/Admin/Application/Commands/CreateAdminLesson/CreateAdminLessonCommandHandler.cs:1` |

## Source Areas

- `Modules/Lessons/Application`
- `Modules/Lessons/Application.Abstractions`
- `Modules/Lessons/Contracts`
- `Modules/Lessons/Domain`
- `Modules/Lessons/Infrastructure`
- `Modules/Lessons/PersistenceModel`
- `Modules/Lessons/Presentation`

## HTTP Surface

### LessonsController

Source: `Modules/Lessons/Presentation/Controllers/LessonsController.cs`

- `GET /api/v{version:apiVersion}/lessons`
- `GET /api/v{version:apiVersion}/lessons/{id:guid}`
- `POST /api/v{version:apiVersion}/lessons/{id:guid}/read`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: NutritionLesson, UserLessonProgress
- Public contract files: 20
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 20
- Interfaces: 5
- DTO/read-model/projection types: 6
- Enums: 1
- Exported repository-shaped contracts: 4
- Contracts referencing domain entities: 2
- `INutritionLessonReadRepository` references `NutritionLesson`, `UserLessonProgress` in `Modules/Lessons/Application.Abstractions/Common/INutritionLessonReadRepository.cs`
- `INutritionLessonWriteRepository` references `NutritionLesson`, `UserLessonProgress` in `Modules/Lessons/Application.Abstractions/Common/INutritionLessonWriteRepository.cs`
- `class LessonErrors`
- `enum LessonSortOption`
- `interface ILessonProgressTransactionRunner`
- `interface INutritionLessonReadModelRepository`
- `interface INutritionLessonReadRepository`
- `interface INutritionLessonRepository`
- `interface INutritionLessonWriteRepository`
- `record CreateLessonCommand`
- `record DeleteLessonCommand`
- `record GetLessonsForAdministrationQuery`
- `record ImportLessonsCommand`
- `record LessonAdministrationItem`
- `record LessonAdminReadModel`
- `record LessonCatalogRequest`
- `record LessonCategoryProgressReadModel`
- `record LessonDetailReadModel`
- `record LessonImportResult`
- `record LessonSummaryPageReadModel`
- `record LessonSummaryReadModel`
- `record UpdateLessonCommand`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 10 of 10 matching test files across 5 layers.
- [application] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Application.Tests/DefaultAdminLessonReadModelTests.cs`
- [domain] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Domain.Tests/IdentifierCopyContractTests.cs`
- [infrastructure] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [presentation] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Presentation.Tests/LessonHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/LessonsModuleExtractionTests.cs`
- [application] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Domain.Tests/LessonsDomainInvariantTests.cs`
- [application] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Application.Tests/LessonAdministrationCompletionTests.cs`
- [application] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Application.Tests/LessonsFeatureTests.cs`
- [application] `Modules/Lessons/tests/FoodDiary.Modules.Lessons.Application.Tests/LessonsValidatorTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
