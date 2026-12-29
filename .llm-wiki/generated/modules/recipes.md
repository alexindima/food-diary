---
id: generated.module.recipes
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Recipes

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Recipes/Application/FoodDiary.Modules.Recipes.Application.csproj`
- Business-module dependencies: Favorites, Images, Products, RecentItems, Users
- Abstraction-contract dependencies: Favorites, Images, Products, RecentItems, Users
- Business-module consumers: Meals, RecipeCommunity
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Recipes | `Favorites.Contracts` | `Modules/Recipes/Application/Models/RecipeOverviewModel.cs:1` |
| Recipes | `Images.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeValues.cs:1` |
| Recipes | `Images.Service.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:6` |
| Recipes | `Products.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:7` |
| Recipes | `Products.Domain.Contracts` | `Modules/Recipes/Application/Commands/DuplicateRecipe/DuplicateRecipeCommandHandler.cs:3` |
| Recipes | `RecentItems.Contracts` | `Modules/Recipes/Application/Services/RecentRecipeLoader.cs:2` |
| Recipes | `Users.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:12` |
| Recipes | `Users.Domain.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:2` |
| Favorites | `Recipes.Domain.Contracts` | `Modules/Favorites/Application/FavoriteRecipes/Commands/AddFavoriteRecipe/AddFavoriteRecipeCommandHandler.cs:2` |
| MealPlanning | `Recipes.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/CreatePersonalMealPlan/CreatePersonalMealPlanCommandHandler.cs:8` |
| Meals | `Recipes.Contracts` | `Modules/Meals/Application/Mappings/MealMappings.cs:4` |
| Meals | `Recipes.Domain.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:15` |
| RecipeCommunity | `Recipes.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:6` |
| RecipeCommunity | `Recipes.Domain.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:1` |

## Source Areas

- `Modules/Recipes/Application`
- `Modules/Recipes/Application.Abstractions`
- `Modules/Recipes/Contracts`
- `Modules/Recipes/PersistenceModel`
- `Modules/Recipes/Presentation`

## HTTP Surface

### AdminCatalogRecipesController

Source: `Modules/Recipes/Presentation/Controllers/AdminCatalogRecipesController.cs`

- `GET /api/v{version:apiVersion}/admin/catalog/recipes/export`
- `POST /api/v{version:apiVersion}/admin/catalog/recipes/preview`
- `POST /api/v{version:apiVersion}/admin/catalog/recipes/import`

### PublicRecipesController

Source: `Modules/Recipes/Presentation/Controllers/PublicRecipesController.cs`

- `GET /api/v{version:apiVersion}/recipes/public`
- `POST /api/v{version:apiVersion}/recipes/public/search`
- `GET /api/v{version:apiVersion}/recipes/public/categories`
- `GET /api/v{version:apiVersion}/recipes/public/{id:guid}`

### RecipeExploreController

Source: `Modules/Recipes/Presentation/Controllers/RecipeExploreController.cs`

- `GET /api/v{version:apiVersion}/recipes/explore`

### RecipesController

Source: `Modules/Recipes/Presentation/Controllers/RecipesController.cs`

- `GET /api/v{version:apiVersion}/recipes`
- `GET /api/v{version:apiVersion}/recipes/overview`
- `GET /api/v{version:apiVersion}/recipes/recent`
- `GET /api/v{version:apiVersion}/recipes/{id:guid}`
- `POST /api/v{version:apiVersion}/recipes`
- `PATCH /api/v{version:apiVersion}/recipes/{id:guid}`
- `DELETE /api/v{version:apiVersion}/recipes/{id:guid}`
- `POST /api/v{version:apiVersion}/recipes/{id:guid}/duplicate`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: Recipe, RecipeIngredient, RecipeStep
- Public contract files: 43
- Observed external consumer groups: 5
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 43
- Interfaces: 18
- DTO/read-model/projection types: 1
- Enums: 1
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 3
- `IRecipeNutritionWriter` references `Recipe` in `Modules/Recipes/Application.Abstractions/Common/IRecipeNutritionWriter.cs`
- `IRecipeReadRepository` references `Recipe` in `Modules/Recipes/Application.Abstractions/Common/IRecipeReadRepository.cs`
- `IRecipeWriteRepository` references `Recipe` in `Modules/Recipes/Application.Abstractions/Common/IRecipeWriteRepository.cs`
- `class RecipeErrors`
- `class RecipeModerationProviderException`
- `class RecipeServingRevision`
- `enum RecipeModerationActionOutcome`
- `interface IRecipeAccessService`
- `interface IRecipeAchievementEvaluationRequest`
- `interface IRecipeCatalogIdReadService`
- `interface IRecipeCoverFileReader`
- `interface IRecipeLookupService`
- `interface IRecipeModerationAdministration`
- `interface IRecipeModerationProvider`
- `interface IRecipeMutationTransactionRunner`
- `interface IRecipeNutritionReadService`
- `interface IRecipeNutritionWriter`
- `interface IRecipeOverviewReadService`
- `interface IRecipePublicationApplier`
- `interface IRecipePublicationQueue`
- `interface IRecipeReadRepository`
- `interface IRecipeRepository`
- `interface IRecipeUsageQuery`
- `interface IRecipeUserPurgeRetentionReadService`
- `interface IRecipeWriteRepository`
- `record RecipeAccessReadItem`
- `record RecipeCoverFileContent`
- `record RecipeImageReadItem`
- `record RecipeModerationCheck`
- `record RecipeModerationContent`
- `record RecipeModerationImage`
- `record RecipeModerationItem`
- `record RecipeModerationPage`
- ... 13 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 60 matching test files across 6 layers.
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/ApplicationDependencyInjectionTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeCategoryTests.cs`
- [presentation] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Presentation.Tests/CatalogRecipeHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/RecipeServingSearchIntegrationTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Recipes/RecipeModerationProviderTests.Failures.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/RecipesModuleExtractionTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CatalogRecipeImportTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeDirectCycleTests.cs`
- [presentation] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Presentation.Tests/PublicRecipeSearchControllerTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Recipes/RecipeModerationProviderTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.CreateCommandTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeFieldChangesTests.cs`
- [presentation] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Presentation.Tests/PublicRecipesHttpQueryTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.DeleteCommandTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeGalleryTests.cs`
- [presentation] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Presentation.Tests/RecipeExploreControllerTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.DuplicateCommandTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeInvariantAndEventsTests.cs`
- [presentation] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Presentation.Tests/RecipeHttpMappingsTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.DuplicatePublishedIngredients.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeLanguageTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.GalleryTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeNutritionEventPayloadTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.NutritionAndIngredientTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeNutritionPolicyTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.Publication.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeNutritionPropertyTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.ReadQueryTests.cs`
- [domain] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests/RecipeNutritionValidationTests.cs`
- [application] `Modules/Recipes/tests/FoodDiary.Modules.Recipes.Application.Tests/CentralRelocated/RecipesFeatureTests.TimeFilterTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
