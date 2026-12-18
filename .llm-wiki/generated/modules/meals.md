---
id: generated.module.meals
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Meals

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Meals/Application/FoodDiary.Modules.Meals.Application.csproj`
- Business-module dependencies: Ai, Favorites, Images, Products, RecentItems, Recipes, Usda, Users
- Abstraction-contract dependencies: Ai, Favorites, Images, Products, RecentItems, Recipes, Usda, Users
- Business-module consumers: Cycles, Dashboard, Export, Gamification, Statistics, Tdee, WeeklyCheckIn, WeeklyGoals
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Meals | `Ai.Contracts` | `Modules/Meals/Application/Commands/CreateMealFromRecognition/CreateMealFromRecognitionCommandHandler.cs:3` |
| Meals | `Favorites.Contracts` | `Modules/Meals/Application/Common/MealReadSupport.cs:3` |
| Meals | `Favorites.Domain.Contracts` | `Modules/Meals/Application/Common/MealReadSupport.cs:4` |
| Meals | `Images.Contracts` | `Modules/Meals/Application/Commands/CreateMeal/CreateMealValues.cs:2` |
| Meals | `Images.Service.Contracts` | `Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs:8` |
| Meals | `Products.Contracts` | `Modules/Meals/Application/Services/MealNutritionCalculator.cs:5` |
| Meals | `Products.Domain.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:14` |
| Meals | `RecentItems.Contracts` | `Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs:7` |
| Meals | `Recipes.Contracts` | `Modules/Meals/Application/Mappings/MealMappings.cs:4` |
| Meals | `Recipes.Domain.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:15` |
| Meals | `Usda.Contracts` | `Modules/Meals/Application/DependencyInjection.cs:1` |
| Meals | `Users.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:16` |
| Meals | `Users.Domain.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:17` |
| Cycles | `Meals.Contracts` | `Modules/Cycles/Application/Queries/GetCycleNutritionSummary/CycleNutritionSummaryCalculator.cs:1` |
| Dashboard | `Meals.Contracts` | `Modules/Dashboard/Application/Services/DashboardStatisticsReadService.cs:3` |
| Dashboard | `Meals.Service.Contracts` | `Modules/Dashboard/Application/Services/DashboardMealsMapper.cs:4` |
| Export | `Meals.Contracts` | `Modules/Export/Application/Queries/ExportDiary/ExportDiaryQueryHandler.cs:2` |
| Favorites | `Meals.Domain.Contracts` | `Modules/Favorites/Application/FavoriteMeals/Commands/AddFavoriteMeal/AddFavoriteMealCommandHandler.cs:2` |
| Gamification | `Meals.Contracts` | `Modules/Gamification/Application/Commands/ReconcileAchievements/ReconcileAchievementsCommandHandler.cs:5` |
| MealPlanning | `Meals.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/SaveCatalogMealPlan/SaveCatalogMealPlanCommandHandler.cs:14` |
| Statistics | `Meals.Contracts` | `Modules/Statistics/Application/Mappings/StatisticsMappings.cs:1` |
| Tdee | `Meals.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:14` |
| WeeklyCheckIn | `Meals.Contracts` | `Modules/WeeklyCheckIn/Application/Queries/GetWeeklyCheckIn/GetWeeklyCheckInQueryHandler.cs:4` |
| WeeklyGoals | `Meals.Contracts` | `Modules/WeeklyGoals/Application/Common/WeeklyGoalProgressReader.cs:3` |

## Source Areas

- `Modules/Meals/Application`
- `Modules/Meals/Application.Abstractions`
- `Modules/Meals/Contracts`
- `Modules/Meals/Domain`
- `Modules/Meals/Domain.Contracts`
- `Modules/Meals/Infrastructure`
- `Modules/Meals/PersistenceModel`
- `Modules/Meals/Presentation`
- `Modules/Meals/Service.Contracts`

## HTTP Surface

### MealRecognitionsController

Source: `Modules/Meals/Presentation/Controllers/MealRecognitionsController.cs`

- `POST /api/v{version:apiVersion}/meals/recognitions/{operationId:guid}/undo`
- `POST /api/v{version:apiVersion}/meals/recognitions/{recognitionId:guid}`

### MealsController

Source: `Modules/Meals/Presentation/Controllers/MealsController.cs`

- `GET /api/v{version:apiVersion}/meals/overview`
- `GET /api/v{version:apiVersion}/meals`
- `GET /api/v{version:apiVersion}/meals/{id:guid}`
- `POST /api/v{version:apiVersion}/meals`
- `PATCH /api/v{version:apiVersion}/meals/{id:guid}`
- `POST /api/v{version:apiVersion}/meals/{id:guid}/repeat`
- `DELETE /api/v{version:apiVersion}/meals/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: Meal, MealItem, MealAiSession, MealAiItem
- Public contract files: 47
- Observed external consumer groups: 11
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 47
- Interfaces: 15
- DTO/read-model/projection types: 12
- Enums: 5
- Exported repository-shaped contracts: 7
- Contracts referencing domain entities: 3
- `IMealReadRepository` references `Meal` in `Modules/Meals/Application.Abstractions/Common/IMealReadRepository.cs`
- `IMealRecognitionReceiptRepository` references `Meal`, `MealRecognitionReceipt` in `Modules/Meals/Application.Abstractions/Common/IMealRecognitionReceiptRepository.cs`
- `IMealWriteRepository` references `Meal` in `Modules/Meals/Application.Abstractions/Common/IMealWriteRepository.cs`
- `class MealErrors`
- `enum AiRecognitionSource`
- `enum MealAiItemResolution`
- `enum MealAiSessionStatus`
- `enum MealItemOrigin`
- `enum MealType`
- `interface IMealAchievementEvaluationRequest`
- `interface IMealActivityReadRepository`
- `interface IMealDailyCalorieReadService`
- `interface IMealItemDisplayReadService`
- `interface IMealNutritionStatisticsReadService`
- `interface IMealProductNutritionQuery`
- `interface IMealProductNutritionReadRepository`
- `interface IMealProjectionReadRepository`
- `interface IMealReadRepository`
- `interface IMealRecognitionOperationReader`
- `interface IMealRecognitionReceiptRepository`
- `interface IMealRecognitionTransactionRunner`
- `interface IMealRepository`
- `interface IMealSourceSnapshotQuery`
- `interface IMealWriteRepository`
- `record GetMealsQuery`
- `record IsMealRecognitionReservedQuery`
- `record MealAiItemModel`
- `record MealAiItemProjectionReadModel`
- `record MealAiSessionModel`
- `record MealAiSessionProjectionReadModel`
- `record MealDailyCalories`
- `record MealDaySummary`
- `record MealItemDisplayReadModel`
- ... 17 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 42 matching test files across 5 layers.
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/MealSnapshotConcurrencyTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/CreateMealCommandValidatorTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/CopiedMealNutritionTests.cs`
- [presentation] `Modules/Meals/tests/FoodDiary.Modules.Meals.Presentation.Tests/MealHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/MealsModuleExtractionTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/CreateMealFromRecognitionTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/IdentifierCopyContractTests.cs`
- [integration] `Modules/Meals/tests/FoodDiary.Modules.Meals.Infrastructure.IntegrationTests/Integration/MealDaySummaryIntegrationTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealAiInvariantTests.cs`
- [integration] `Modules/Meals/tests/FoodDiary.Modules.Meals.Infrastructure.IntegrationTests/Integration/MealItemDisplayReadServiceIntegrationTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealNutritionServiceTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealDomainEventLifecycleTests.cs`
- [integration] `Modules/Meals/tests/FoodDiary.Modules.Meals.Infrastructure.IntegrationTests/Integration/MealRecognitionReceiptIntegrationTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsAdditionalValidatorTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealEnumContractTests.cs`
- [integration] `Modules/Meals/tests/FoodDiary.Modules.Meals.Infrastructure.IntegrationTests/Integration/MealRecognitionTransactionIntegrationTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.CreateCommandTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealExtractedInvariantTests.cs`
- [integration] `Modules/Meals/tests/FoodDiary.Modules.Meals.Infrastructure.IntegrationTests/Integration/MealRepeatVersionIntegrationTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.DaySummaryTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealIdInvariantTests.cs`
- [integration] `Modules/Meals/tests/FoodDiary.Modules.Meals.Infrastructure.IntegrationTests/Integration/MealRepositoryIntegrationTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.DiaryConsistency.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealInvariantTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.MappingTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/MealRecognitionReceiptTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.ReadQueryTests.cs`
- [domain] `Modules/Meals/tests/FoodDiary.Modules.Meals.Domain.Tests/RecipeSnapshotCompatibilityTests.cs`
- [application] `Modules/Meals/tests/FoodDiary.Modules.Meals.Application.Tests/MealsFeatureTests.RepeatAndDeleteCommandTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
