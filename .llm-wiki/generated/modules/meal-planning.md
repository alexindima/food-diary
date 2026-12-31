---
id: generated.module.meal-planning
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# MealPlanning

## Graph

- Origin: extracted-project
- Extracted project: `Modules/MealPlanning/Application/FoodDiary.Modules.MealPlanning.Application.csproj`
- Business-module dependencies: Products, Users
- Abstraction-contract dependencies: Meals, Products, Recipes, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| MealPlanning | `Meals.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AddMealPlanRecipe/AddMealPlanRecipeCommandHandler.cs:10` |
| MealPlanning | `Products.Contracts` | `Modules/MealPlanning/Application/ShoppingLists/Commands/CreateShoppingList/CreateShoppingListCommandHandler.cs:6` |
| MealPlanning | `Products.Domain.Contracts` | `Modules/MealPlanning/Application/ShoppingLists/Common/ShoppingListCreationItem.cs:1` |
| MealPlanning | `Recipes.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AddMealPlanRecipe/AddMealPlanRecipeCommandHandler.cs:11` |
| MealPlanning | `Users.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AddMealPlanRecipe/AddMealPlanRecipeCommandHandler.cs:13` |

## Source Areas

- `Modules/MealPlanning/Application`
- `Modules/MealPlanning/Application.Abstractions`
- `Modules/MealPlanning/Application.Abstractions/MealPlans`
- `Modules/MealPlanning/Application.Abstractions/ShoppingLists`
- `Modules/MealPlanning/Domain`
- `Modules/MealPlanning/Infrastructure`
- `Modules/MealPlanning/PersistenceModel`
- `Modules/MealPlanning/Presentation`

## HTTP Surface

### AdminMealPlansController

Source: `Modules/MealPlanning/Presentation/MealPlans/Controllers/AdminMealPlansController.cs`

- `GET /api/v{version:apiVersion}/admin/meal-plans`
- `GET /api/v{version:apiVersion}/admin/meal-plans/recipes`
- `GET /api/v{version:apiVersion}/admin/meal-plans/{id:guid}`
- `POST /api/v{version:apiVersion}/admin/meal-plans`
- `PUT /api/v{version:apiVersion}/admin/meal-plans/{id:guid}`

### MealPlanScheduleController

Source: `Modules/MealPlanning/Presentation/MealPlans/Controllers/MealPlanScheduleController.cs`

- `GET /api/v{version:apiVersion}/meal-plans/active`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/start`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/finish`

### MealPlanShoppingListsController

Source: `Modules/MealPlanning/Presentation/MealPlans/Controllers/MealPlanShoppingListsController.cs`

- `GET /api/v{version:apiVersion}/meal-plans/{id:guid}/shopping-list`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/shopping-list`

### MealPlansController

Source: `Modules/MealPlanning/Presentation/MealPlans/Controllers/MealPlansController.cs`

- `POST /api/v{version:apiVersion}/meal-plans/preview`
- `POST /api/v{version:apiVersion}/meal-plans`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/meals`
- `DELETE /api/v{version:apiVersion}/meal-plans/{id:guid}`
- `GET /api/v{version:apiVersion}/meal-plans`
- `GET /api/v{version:apiVersion}/meal-plans/{id:guid}`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/adopt`

### ShoppingListsController

Source: `Modules/MealPlanning/Presentation/ShoppingLists/Controllers/ShoppingListsController.cs`

- `GET /api/v{version:apiVersion}/shopping-lists/overview`
- `GET /api/v{version:apiVersion}/shopping-lists/current`
- `GET /api/v{version:apiVersion}/shopping-lists/page`
- `GET /api/v{version:apiVersion}/shopping-lists/{id:guid}`
- `POST /api/v{version:apiVersion}/shopping-lists`
- `POST /api/v{version:apiVersion}/shopping-lists/{id:guid}/append`
- `PATCH /api/v{version:apiVersion}/shopping-lists/{id:guid}`
- `DELETE /api/v{version:apiVersion}/shopping-lists/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: MealPlan, MealPlanDay, MealPlanMeal, MealPlanProduct, ShoppingList, ShoppingListItem, ShoppingListItemSource
- Public contract files: 27
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 27
- Interfaces: 12
- DTO/read-model/projection types: 10
- Enums: 1
- Exported repository-shaped contracts: 9
- Contracts referencing domain entities: 9
- `CatalogMealPlanRevision` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/CatalogMealPlanRevision.cs`
- `IMealPlanCatalogRepository` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanCatalogRepository.cs`
- `IMealPlanCompositionReader` references `MealPlanProductSnapshot`, `MealPlanRecipeSnapshot` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanCompositionReader.cs`
- `IMealPlanReadRepository` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanReadRepository.cs`
- `IMealPlanWriteRepository` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanWriteRepository.cs`
- `MealPlanErrors` references `MealPlan`, `MealPlanIngredientBudget` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/MealPlanErrors.cs`
- `MealPlanProductReadModel` references `MealPlanProductSnapshot` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Models/MealPlanProductReadModel.cs`
- `IShoppingListReadRepository` references `ShoppingList` in `Modules/MealPlanning/Application.Abstractions/ShoppingLists/Common/IShoppingListReadRepository.cs`
- `IShoppingListWriteRepository` references `ShoppingList` in `Modules/MealPlanning/Application.Abstractions/ShoppingLists/Common/IShoppingListWriteRepository.cs`
- `class CatalogMealPlanRevision`
- `class MealPlanErrors`
- `class MealPlanScheduleRevision`
- `class ShoppingListErrors`
- `enum PersonalPlanDeleteResult`
- `interface IMealPlanCatalogRecipeReader`
- `interface IMealPlanCatalogRepository`
- `interface IMealPlanCatalogTransactionRunner`
- `interface IMealPlanCompositionReader`
- `interface IMealPlanReadModelRepository`
- `interface IMealPlanReadRepository`
- `interface IMealPlanRepository`
- `interface IMealPlanWriteRepository`
- `interface IShoppingListReadModelRepository`
- `interface IShoppingListReadRepository`
- `interface IShoppingListRepository`
- `interface IShoppingListWriteRepository`
- `record CatalogRecipeReadModel`
- `record MealPlanDayReadModel`
- `record MealPlanMealReadModel`
- `record MealPlanProductReadModel`
- `record MealPlanReadModel`
- `record MealPlanSummaryReadModel`
- `record ShoppingListItemReadModel`
- `record ShoppingListItemSourceReadModel`
- `record ShoppingListReadModel`
- `record ShoppingListSummaryReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 51 matching test files across 5 layers.
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/CatalogMealPlanTests.cs`
- [integration] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Infrastructure.IntegrationTests/CatalogMealPlanRepositoryIntegrationTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/AdminMealPlansControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/MealPlanningModuleExtractionTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/AddMealPlanRecipeTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/DietTypeContractTests.cs`
- [integration] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Infrastructure.IntegrationTests/MealPlanningPersistenceCompatibilityTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/CatalogMealPlanHttpMappingsTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/CatalogMealPlanBoundaryTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanDayBoundaryTests.cs`
- [integration] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Infrastructure.IntegrationTests/PersonalMealPlanIntegrationTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/MealPlanDeleteControllerTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/DeleteMealPlanTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanIngredientGraphTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/MealPlanHttpMappingsTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.PrivateIngredientUnits.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanInvariantTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/ShoppingListHttpMappingsTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.ProductSchedule.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanPersistenceShapeTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.Schedule.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanProductTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.ShoppingItemLimits.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanRecipeSnapshotTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.ShoppingQuantities.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanningExtractedInvariantTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.ShoppingRange.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanningIdConversionTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.SourceFilter.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
