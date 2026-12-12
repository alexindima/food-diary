---
id: generated.module.weekly-goals
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# WeeklyGoals

## Graph

- Origin: extracted-project
- Extracted project: `Modules/WeeklyGoals/Application/FoodDiary.Modules.WeeklyGoals.Application.csproj`
- Business-module dependencies: Meals, Notifications, Users
- Abstraction-contract dependencies: Meals, Notifications, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| WeeklyGoals | `Meals.Contracts` | `Modules/WeeklyGoals/Application/Common/WeeklyGoalProgressReader.cs:3` |
| WeeklyGoals | `Notifications.Contracts` | `Modules/WeeklyGoals/Application/Commands/SendWeeklyGoalReminders/SendWeeklyGoalRemindersCommandHandler.cs:3` |
| WeeklyGoals | `Users.Contracts` | `Modules/WeeklyGoals/Application/Commands/UpsertWeeklyGoal/UpsertWeeklyGoalCommandHandler.cs:5` |
| WeeklyGoals | `Users.Domain.Contracts` | `Modules/WeeklyGoals/Application/Commands/UpsertWeeklyGoal/UpsertWeeklyGoalCommandHandler.cs:11` |

## Source Areas

- `Modules/WeeklyGoals/Application`
- `Modules/WeeklyGoals/Application.Abstractions`
- `Modules/WeeklyGoals/PersistenceModel`
- `Modules/WeeklyGoals/Presentation`

## HTTP Surface

### WeeklyGoalsController

Source: `Modules/WeeklyGoals/Presentation/Controllers/WeeklyGoalsController.cs`

- `GET /api/v{version:apiVersion}/weekly-goals`
- `PUT /api/v{version:apiVersion}/weekly-goals`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: WeeklyGoal
- Public contract files: 5
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 5
- Interfaces: 3
- DTO/read-model/projection types: 1
- Enums: 0
- Exported repository-shaped contracts: 1
- Contracts referencing domain entities: 2
- `IWeeklyGoalReminderBatch` references `WeeklyGoal` in `Modules/WeeklyGoals/Application.Abstractions/Common/IWeeklyGoalReminderBatch.cs`
- `IWeeklyGoalRepository` references `WeeklyGoal` in `Modules/WeeklyGoals/Application.Abstractions/Common/IWeeklyGoalRepository.cs`
- `interface IWeeklyGoalReminderBatch`
- `interface IWeeklyGoalRepository`
- `interface IWeeklyGoalTransactionRunner`
- `record WeeklyGoalReadModel`
- `record WeeklyGoalReminderCursor`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 15 of 15 matching test files across 6 layers.
- [application] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Application.Tests/InvalidCalendarZoneTests.cs`
- [domain] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Domain.Tests/IdentifierCopyContractTests.cs`
- [integration] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Infrastructure.Tests/WeeklyGoalRepositoryIntegrationTests.cs`
- [infrastructure] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Infrastructure.Tests/WeeklyGoalTypedReminderPersistenceTests.cs`
- [presentation] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Presentation.Tests/WeeklyGoalsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/WeeklyGoalsModuleExtractionTests.cs`
- [application] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Application.Tests/SendWeeklyGoalRemindersCommandHandlerTests.cs`
- [domain] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Domain.Tests/WeeklyGoalIdInvariantTests.cs`
- [integration] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Infrastructure.Tests/WeeklyGoalTransactionIntegrationTests.cs`
- [application] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Application.Tests/WeeklyGoalFeatureTests.cs`
- [domain] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Domain.Tests/WeeklyGoalInvariantTests.cs`
- [application] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Application.Tests/WeeklyGoalValidationTests.cs`
- [domain] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Domain.Tests/WeeklyGoalReminderSettingsTests.cs`
- [domain] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Domain.Tests/WeeklyGoalTypedReminderTests.cs`
- [domain] `Modules/WeeklyGoals/tests/FoodDiary.Modules.WeeklyGoals.Domain.Tests/WeeklyGoals/WeeklyGoalTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
