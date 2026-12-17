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
| MealPlanning | `Meals.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/SaveCatalogMealPlan/SaveCatalogMealPlanCommandHandler.cs:14` |
| MealPlanning | `Products.Contracts` | `Modules/MealPlanning/Application/ShoppingLists/Commands/CreateShoppingList/CreateShoppingListCommandHandler.cs:6` |
| MealPlanning | `Products.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/GenerateShoppingList/GenerateShoppingListCommandHandler.cs:1` |
| MealPlanning | `Recipes.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/GenerateShoppingList/GenerateShoppingListCommandHandler.cs:2` |
| MealPlanning | `Users.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AdoptMealPlan/AdoptMealPlanCommandHandler.cs:7` |
| MealPlanning | `Users.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AdoptMealPlan/AdoptMealPlanCommandHandler.cs:10` |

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

### MealPlansController

Source: `Modules/MealPlanning/Presentation/MealPlans/Controllers/MealPlansController.cs`

- `DELETE /api/v{version:apiVersion}/meal-plans/{id:guid}`
- `GET /api/v{version:apiVersion}/meal-plans`
- `GET /api/v{version:apiVersion}/meal-plans/{id:guid}`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/adopt`
- `POST /api/v{version:apiVersion}/meal-plans/{id:guid}/shopping-list`

### ShoppingListsController

Source: `Modules/MealPlanning/Presentation/ShoppingLists/Controllers/ShoppingListsController.cs`

- `GET /api/v{version:apiVersion}/shopping-lists/overview`
- `GET /api/v{version:apiVersion}/shopping-lists/current`
- `GET /api/v{version:apiVersion}/shopping-lists/page`
- `GET /api/v{version:apiVersion}/shopping-lists/{id:guid}`
- `POST /api/v{version:apiVersion}/shopping-lists`
- `PATCH /api/v{version:apiVersion}/shopping-lists/{id:guid}`
- `DELETE /api/v{version:apiVersion}/shopping-lists/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: MealPlan, MealPlanDay, MealPlanMeal, ShoppingList, ShoppingListItem, ShoppingListItemSource
- Public contract files: 25
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 25
- Interfaces: 12
- DTO/read-model/projection types: 9
- Enums: 0
- Exported repository-shaped contracts: 9
- Contracts referencing domain entities: 7
- `CatalogMealPlanRevision` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/CatalogMealPlanRevision.cs`
- `IMealPlanCatalogRepository` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanCatalogRepository.cs`
- `IMealPlanCompositionReader` references `MealPlanRecipeSnapshot` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanCompositionReader.cs`
- `IMealPlanReadRepository` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanReadRepository.cs`
- `IMealPlanWriteRepository` references `MealPlan` in `Modules/MealPlanning/Application.Abstractions/MealPlans/Common/IMealPlanWriteRepository.cs`
- `IShoppingListReadRepository` references `ShoppingList` in `Modules/MealPlanning/Application.Abstractions/ShoppingLists/Common/IShoppingListReadRepository.cs`
- `IShoppingListWriteRepository` references `ShoppingList` in `Modules/MealPlanning/Application.Abstractions/ShoppingLists/Common/IShoppingListWriteRepository.cs`
- `class CatalogMealPlanRevision`
- `class MealPlanErrors`
- `class MealPlanIngredientBudget`
- `class ShoppingListErrors`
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
- `record MealPlanReadModel`
- `record MealPlanSummaryReadModel`
- `record ShoppingListItemReadModel`
- `record ShoppingListItemSourceReadModel`
- `record ShoppingListReadModel`
- `record ShoppingListSummaryReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 43 matching test files across 5 layers.
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/CatalogMealPlanTests.cs`
- [integration] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Infrastructure.IntegrationTests/CatalogMealPlanRepositoryIntegrationTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/AdminMealPlansControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/MealPlanningModuleExtractionTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/CatalogMealPlanBoundaryTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/DietTypeContractTests.cs`
- [integration] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Infrastructure.IntegrationTests/MealPlanningPersistenceCompatibilityTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/CatalogMealPlanHttpMappingsTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/DeleteMealPlanTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanDayBoundaryTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/MealPlanDeleteControllerTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.PrivateIngredientUnits.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanInvariantTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/MealPlanHttpMappingsTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.ShoppingItemLimits.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanPersistenceShapeTests.cs`
- [presentation] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Presentation.Tests/ShoppingListHttpMappingsTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.ShoppingQuantities.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanRecipeSnapshotTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.SourceFilter.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanningExtractedInvariantTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.TextIngredients.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/MealPlanningIdConversionTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansFeatureTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/PlannedQuantityTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/MealPlansValidatorTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/ShoppingListInvariantTests.cs`
- [application] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Application.Tests/MealPlans/SaveCatalogMealPlanTests.cs`
- [domain] `Modules/MealPlanning/tests/FoodDiary.Modules.MealPlanning.Domain.Tests/ShoppingQuantityTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
