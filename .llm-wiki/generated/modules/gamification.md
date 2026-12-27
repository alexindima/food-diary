---
id: generated.module.gamification
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Gamification

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Gamification/Application/FoodDiary.Modules.Gamification.Application.csproj`
- Business-module dependencies: Meals, Users
- Abstraction-contract dependencies: Meals, Users
- Business-module consumers: Admin, Hydration, Lessons
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Gamification | `Meals.Contracts` | `Modules/Gamification/Application/Queries/GetGamification/GetGamificationQueryHandler.cs:4` |
| Gamification | `Users.Contracts` | `Modules/Gamification/Application/Commands/ReconcileAchievements/ReconcileAchievementsCommandHandler.cs:1` |
| Gamification | `Users.Domain.Contracts` | `Modules/Gamification/Application/Commands/ReconcileAchievements/ReconcileAchievementsCommandHandler.cs:10` |
| Admin | `Gamification.Contracts` | `Modules/Admin/Application/Commands/CreateAdminAchievementDefinition/CreateAdminAchievementDefinitionCommand.cs:2` |
| Admin | `Gamification.Domain.Contracts` | `Modules/Admin/Application/Commands/CreateAdminAchievementDefinition/CreateAdminAchievementDefinitionCommandValidator.cs:1` |
| Hydration | `Gamification.Contracts` | `Modules/Hydration/Application/Commands/CreateHydrationEntry/CreateHydrationEntryCommandHandler.cs:7` |
| Lessons | `Gamification.Contracts` | `Modules/Lessons/Application/Commands/MarkLessonRead/MarkLessonReadCommandHandler.cs:3` |

## Source Areas

- `Modules/Gamification/Application`
- `Modules/Gamification/Application.Abstractions`
- `Modules/Gamification/Contracts`
- `Modules/Gamification/Presentation`

## HTTP Surface

### GamificationController

Source: `Modules/Gamification/Presentation/Controllers/GamificationController.cs`

- `GET /api/v{version:apiVersion}/gamification`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: AchievementDefinition, UserAchievement, AchievementEvaluationOutboxMessage
- Public contract files: 15
- Observed external consumer groups: 6
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 15
- Interfaces: 6
- DTO/read-model/projection types: 2
- Enums: 0
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 2
- `IAchievementDefinitionStore` references `AchievementDefinition` in `Modules/Gamification/Application.Abstractions/Achievements/Common/IAchievementDefinitionStore.cs`
- `IUserAchievementStore` references `UserAchievement` in `Modules/Gamification/Application.Abstractions/Achievements/Common/IUserAchievementStore.cs`
- `class AchievementDefinitionErrors`
- `interface IAchievementDefinitionReadModelRepository`
- `interface IAchievementDefinitionStore`
- `interface IAchievementEvaluationOutbox`
- `interface IAchievementEvaluationOutboxProcessor`
- `interface IAchievementMetricReader`
- `interface IUserAchievementStore`
- `record AchievementDefinitionAdminModel`
- `record AchievementDefinitionCreateInput`
- `record AchievementDefinitionUpdateInput`
- `record AchievementGrantModel`
- `record CreateAchievementDefinitionCommand`
- `record GetAchievementDefinitionsForAdministrationQuery`
- `record ReconcileAchievementsCommand`
- `record UpdateAchievementDefinitionCommand`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 23 of 23 matching test files across 6 layers.
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/GamificationCalendarTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/AchievementAwardServiceTests.ScheduledStreaks.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/AchievementDefinitionAtomicityTests.cs`
- [infrastructure] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Infrastructure.Tests/Persistence/AchievementPersistenceTests.cs`
- [presentation] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Presentation.Tests/GamificationHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/GamificationModuleExtractionTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/AchievementAwardServiceTests.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/AchievementRequiredKeyTests.cs`
- [infrastructure] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Infrastructure.Tests/Persistence/OutboxReplayStreamTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/AchievementDefinitionAdministrationServiceTests.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/AchievementTargetValidationTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/AchievementTargetTests.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/AchievementVersionOverflowTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/GamificationCalculatorTests.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/Achievements/AchievementDefinitionTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/GamificationFeatureTests.AchievementCalendars.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/Achievements/UserAchievementTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/GamificationFeatureTests.DatedProfile.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/GamificationIdConversionTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/GamificationFeatureTests.cs`
- [domain] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Domain.Tests/IdentifierCopyContractTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/InvalidCalendarZoneTests.cs`
- [application] `Modules/Gamification/tests/FoodDiary.Modules.Gamification.Application.Tests/ReconcileAchievementsCommandHandlerTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
