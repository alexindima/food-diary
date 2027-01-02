---
id: generated.module.favorites
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Favorites

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Favorites/Application/FoodDiary.Modules.Favorites.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Meals, Products, Recipes, Users
- Business-module consumers: Meals, Products, Recipes
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Favorites | `Meals.Domain.Contracts` | `Modules/Favorites/Application/FavoriteMeals/Commands/AddFavoriteMeal/AddFavoriteMealCommandHandler.cs:2` |
| Favorites | `Products.Domain.Contracts` | `Modules/Favorites/Application/FavoriteProducts/Commands/AddFavoriteProduct/AddFavoriteProductCommandHandler.cs:3` |
| Favorites | `Recipes.Domain.Contracts` | `Modules/Favorites/Application/FavoriteRecipes/Commands/AddFavoriteRecipe/AddFavoriteRecipeCommandHandler.cs:2` |
| Favorites | `Users.Domain.Contracts` | `Modules/Favorites/Application/FavoriteMeals/Commands/AddFavoriteMeal/AddFavoriteMealCommandHandler.cs:11` |
| Meals | `Favorites.Contracts` | `Modules/Meals/Application/Commands/UndoRepeatedMealDay/UndoRepeatedMealDayCommandHandler.cs:4` |
| Meals | `Favorites.Domain.Contracts` | `Modules/Meals/Application/Common/MealReadSupport.cs:4` |
| Products | `Favorites.Contracts` | `Modules/Products/Application/Models/ProductOverviewModel.cs:1` |
| Recipes | `Favorites.Contracts` | `Modules/Recipes/Application/Mappings/RecipeOverviewReadMappings.cs:2` |

## Source Areas

- `Modules/Favorites/Application`
- `Modules/Favorites/Application.Abstractions`
- `Modules/Favorites/Contracts`
- `Modules/Favorites/Domain`
- `Modules/Favorites/Domain.Contracts`
- `Modules/Favorites/Infrastructure`
- `Modules/Favorites/PersistenceModel`
- `Modules/Favorites/Presentation`

## HTTP Surface

### FavoriteMealsController

Source: `Modules/Favorites/Presentation/Features/FavoriteMeals/Controllers/FavoriteMealsController.cs`

- `GET /api/v{version:apiVersion}/favorite-meals/page`
- `GET /api/v{version:apiVersion}/favorite-meals/lookup`
- `GET /api/v{version:apiVersion}/favorite-meals/check/{mealId:guid}`
- `POST /api/v{version:apiVersion}/favorite-meals`
- `POST /api/v{version:apiVersion}/favorite-meals/{id:guid}/restore`
- `DELETE /api/v{version:apiVersion}/favorite-meals/{id:guid}`

### FavoriteProductsController

Source: `Modules/Favorites/Presentation/Features/FavoriteProducts/Controllers/FavoriteProductsController.cs`

- `GET /api/v{version:apiVersion}/favorite-products/page`
- `GET /api/v{version:apiVersion}/favorite-products/check/{productId:guid}`
- `POST /api/v{version:apiVersion}/favorite-products`
- `PUT /api/v{version:apiVersion}/favorite-products/{id:guid}`
- `DELETE /api/v{version:apiVersion}/favorite-products/{id:guid}`

### FavoriteRecipesController

Source: `Modules/Favorites/Presentation/Features/FavoriteRecipes/Controllers/FavoriteRecipesController.cs`

- `GET /api/v{version:apiVersion}/favorite-recipes/page`
- `GET /api/v{version:apiVersion}/favorite-recipes/check/{recipeId:guid}`
- `GET /api/v{version:apiVersion}/favorite-recipes/lookup`
- `POST /api/v{version:apiVersion}/favorite-recipes`
- `PUT /api/v{version:apiVersion}/favorite-recipes/{id:guid}`
- `DELETE /api/v{version:apiVersion}/favorite-recipes/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: FavoriteMeal, FavoriteProduct, FavoriteRecipe
- Public contract files: 49
- Observed external consumer groups: 6
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 49
- Interfaces: 18
- DTO/read-model/projection types: 14
- Enums: 0
- Exported repository-shaped contracts: 12
- Contracts referencing domain entities: 6
- `IFavoriteMealReadRepository` references `FavoriteMeal` in `Modules/Favorites/Application.Abstractions/FavoriteMeals/Common/IFavoriteMealReadRepository.cs`
- `IFavoriteMealWriteRepository` references `FavoriteMeal` in `Modules/Favorites/Application.Abstractions/FavoriteMeals/Common/IFavoriteMealWriteRepository.cs`
- `IFavoriteProductReadRepository` references `FavoriteProduct` in `Modules/Favorites/Application.Abstractions/FavoriteProducts/Common/IFavoriteProductReadRepository.cs`
- `IFavoriteProductWriteRepository` references `FavoriteProduct` in `Modules/Favorites/Application.Abstractions/FavoriteProducts/Common/IFavoriteProductWriteRepository.cs`
- `IFavoriteRecipeReadRepository` references `FavoriteRecipe` in `Modules/Favorites/Application.Abstractions/FavoriteRecipes/Common/IFavoriteRecipeReadRepository.cs`
- `IFavoriteRecipeWriteRepository` references `FavoriteRecipe` in `Modules/Favorites/Application.Abstractions/FavoriteRecipes/Common/IFavoriteRecipeWriteRepository.cs`
- `class FavoriteMealErrors`
- `class FavoriteProductErrors`
- `class FavoriteRecipeErrors`
- `interface IFavoriteMealQuery`
- `interface IFavoriteMealReadModelRepository`
- `interface IFavoriteMealReadRepository`
- `interface IFavoriteMealRepository`
- `interface IFavoriteMealSourceReadService`
- `interface IFavoriteMealWriteRepository`
- `interface IFavoriteProductQuery`
- `interface IFavoriteProductReadModelRepository`
- `interface IFavoriteProductReadRepository`
- `interface IFavoriteProductRepository`
- `interface IFavoriteProductSourceReadService`
- `interface IFavoriteProductWriteRepository`
- `interface IFavoriteRecipeQuery`
- `interface IFavoriteRecipeReadModelRepository`
- `interface IFavoriteRecipeReadRepository`
- `interface IFavoriteRecipeRepository`
- `interface IFavoriteRecipeSourceReadService`
- `interface IFavoriteRecipeWriteRepository`
- `record FavoriteMealModel`
- `record FavoriteMealReadModel`
- `record FavoriteMealSourceModel`
- `record FavoriteProductModel`
- `record FavoriteProductOverviewModel`
- `record FavoriteProductReadModel`
- `record FavoriteProductSourceModel`
- `record FavoriteRecipeLinkModel`
- `record FavoriteRecipeLinkReadModel`
- ... 19 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 31 matching test files across 4 layers.
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteCommandValidatorTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/ContentInvariantTests.cs`
- [presentation] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Presentation.Tests/FavoriteMealHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/FavoritesContractOwnershipTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteMeals/FavoriteMealReadServiceCoverageTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/FavoriteDisplayNameBoundaryTests.cs`
- [presentation] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Presentation.Tests/FavoriteMealsRestoreControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/FavoritesModuleExtractionTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteMeals/FavoriteMealsFeatureTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/FavoriteIdConversionTests.cs`
- [presentation] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Presentation.Tests/FavoriteProductHttpMappingsTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteMeals/FavoriteMealsValidatorTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/FavoriteInvariantTests.cs`
- [presentation] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Presentation.Tests/FavoriteProductsControllerTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteMeals/GetFavoriteMealPageTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/FavoriteMealRestoreTests.cs`
- [presentation] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Presentation.Tests/FavoriteRecipeHttpMappingsTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteMeals/LookupFavoriteMealsTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/FavoritePortionIdempotencyTests.cs`
- [presentation] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Presentation.Tests/FavoriteRecipesControllerTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteMeals/RestoreFavoriteMealTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/IdentifierCopyContractTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteProducts/FavoriteProductsAdditionalFeatureTests.cs`
- [domain] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Domain.Tests/PreferredProductQuantityTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteProducts/GetFavoriteProductPageTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteProducts/ReadFavoriteProductOverviewTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteRecipes/FavoriteRecipesAdditionalFeatureTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteRecipes/GetFavoriteRecipePageTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteRecipes/ReadFavoriteRecipeOverviewTests.cs`
- [application] `Modules/Favorites/tests/FoodDiary.Modules.Favorites.Application.Tests/FavoriteWriteContractTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
