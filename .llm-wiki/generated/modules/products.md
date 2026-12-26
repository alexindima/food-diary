---
id: generated.module.products
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Products

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Products/Application/FoodDiary.Modules.Products.Application.csproj`
- Business-module dependencies: Favorites, Images, OpenFoodFacts, RecentItems, Usda, Users
- Abstraction-contract dependencies: Favorites, Images, OpenFoodFacts, RecentItems, Usda, Users
- Business-module consumers: MealPlanning, Meals, Recipes
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Products | `Favorites.Contracts` | `Modules/Products/Application/Models/ProductOverviewModel.cs:1` |
| Products | `Images.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductValues.cs:3` |
| Products | `Images.Service.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductCommandHandler.cs:7` |
| Products | `OpenFoodFacts.Contracts` | `Modules/Products/Application/SearchSuggestions/OpenFoodFactsProductSearchSuggestionProvider.cs:2` |
| Products | `RecentItems.Contracts` | `Modules/Products/Application/Services/RecentProductLoader.cs:4` |
| Products | `Usda.Contracts` | `Modules/Products/Application/DependencyInjection.cs:1` |
| Products | `Users.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductCommandHandler.cs:11` |
| Products | `Users.Domain.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductValuePreparer.cs:9` |
| Favorites | `Products.Domain.Contracts` | `Modules/Favorites/Application/FavoriteProducts/Commands/AddFavoriteProduct/AddFavoriteProductCommandHandler.cs:3` |
| MealPlanning | `Products.Contracts` | `Modules/MealPlanning/Application/ShoppingLists/Commands/CreateShoppingList/CreateShoppingListCommandHandler.cs:6` |
| MealPlanning | `Products.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/GenerateShoppingList/GenerateShoppingListCommandHandler.cs:1` |
| Meals | `Products.Contracts` | `Modules/Meals/Application/Services/MealNutritionCalculator.cs:5` |
| Meals | `Products.Domain.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:14` |
| Recipes | `Products.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:7` |
| Recipes | `Products.Domain.Contracts` | `Modules/Recipes/Application/Commands/DuplicateRecipe/DuplicateRecipeCommandHandler.cs:3` |
| Usda | `Products.Domain.Contracts` | `Modules/Usda/Application/Commands/LinkProductToUsdaFood/LinkProductToUsdaFoodCommandHandler.cs:1` |

## Source Areas

- `Modules/Products/Application`
- `Modules/Products/Application.Abstractions`
- `Modules/Products/Contracts`
- `Modules/Products/PersistenceModel`
- `Modules/Products/Presentation`

## HTTP Surface

### AdminCatalogProductsController

Source: `Modules/Products/Presentation/Controllers/AdminCatalogProductsController.cs`

- `GET /api/v{version:apiVersion}/admin/catalog/products/export`
- `POST /api/v{version:apiVersion}/admin/catalog/products/preview`
- `POST /api/v{version:apiVersion}/admin/catalog/products/import`

### ProductSuggestionsController

Source: `Modules/Products/Presentation/Controllers/ProductSuggestionsController.cs`

- `GET /api/v{version:apiVersion}/products/suggestions`

### ProductsController

Source: `Modules/Products/Presentation/Controllers/ProductsController.cs`

- `GET /api/v{version:apiVersion}/products`
- `GET /api/v{version:apiVersion}/products/overview`
- `GET /api/v{version:apiVersion}/products/recent`
- `GET /api/v{version:apiVersion}/products/{id:guid}`
- `POST /api/v{version:apiVersion}/products`
- `PATCH /api/v{version:apiVersion}/products/{id:guid}`
- `DELETE /api/v{version:apiVersion}/products/{id:guid}`
- `POST /api/v{version:apiVersion}/products/{id:guid}/duplicate`

### PublicProductsController

Source: `Modules/Products/Presentation/Controllers/PublicProductsController.cs`

- `GET /api/v{version:apiVersion}/products/public/{id:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: Product
- Public contract files: 21
- Observed external consumer groups: 6
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 21
- Interfaces: 12
- DTO/read-model/projection types: 1
- Enums: 1
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 3
- `IProductReadRepository` references `Product` in `Modules/Products/Application.Abstractions/Common/IProductReadRepository.cs`
- `IProductRepository` references `Product` in `Modules/Products/Application.Abstractions/Common/IProductRepository.cs`
- `IProductWriteRepository` references `Product` in `Modules/Products/Application.Abstractions/Common/IProductWriteRepository.cs`
- `class ProductErrors`
- `enum ProductCatalogLanguage`
- `interface IProductCatalogIdReadService`
- `interface IProductMeasurementReadService`
- `interface IProductMutationTransactionRunner`
- `interface IProductNutritionReadService`
- `interface IProductOverviewReadService`
- `interface IProductReadRepository`
- `interface IProductRepository`
- `interface IProductShoppingReadService`
- `interface IProductSnapshotReadService`
- `interface IProductUsageQuery`
- `interface IProductUserPurgeRetentionReadService`
- `interface IProductWriteRepository`
- `record ProductImageReadItem`
- `record ProductMeasurementSnapshot`
- `record ProductNutritionSnapshot`
- `record ProductOverviewReadItem`
- `record ProductQueryFilters`
- `record ProductShoppingSnapshot`
- `record ProductSnapshotReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 45 matching test files across 5 layers.
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/ApplicationDependencyInjectionTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/CopiedProductUpdateTests.cs`
- [integration] `Modules/Products/tests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests/FavoriteProductSourceReadServiceTests.cs`
- [presentation] `Modules/Products/tests/FoodDiary.Modules.Products.Presentation.Tests/AdminCatalogProductsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ProductsModuleExtractionTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/CatalogProductImportTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/FoodQualityScoreBoundaryTests.cs`
- [integration] `Modules/Products/tests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests/Integration/CatalogIdReadServiceIntegrationTests.cs`
- [presentation] `Modules/Products/tests/FoodDiary.Modules.Products.Presentation.Tests/CatalogProductHttpMappingsTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/CentralRelocated/ProductSearchSuggestionTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/IdentifierCopyContractTests.cs`
- [integration] `Modules/Products/tests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests/Integration/ProductLookupIntegrationTests.cs`
- [presentation] `Modules/Products/tests/FoodDiary.Modules.Products.Presentation.Tests/ProductHttpMappingsTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/CentralRelocated/ProductsFeatureTests.ReadQueryTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/ProductExtractedInvariantTests.cs`
- [integration] `Modules/Products/tests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests/Integration/ProductRepositoryIntegrationTests.cs`
- [presentation] `Modules/Products/tests/FoodDiary.Modules.Products.Presentation.Tests/ProductSuggestionsControllerTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/ExportCatalogProductsQueryTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/ProductFieldChangeTests.cs`
- [integration] `Modules/Products/tests/FoodDiary.Modules.Products.Infrastructure.IntegrationTests/Integration/ProductSnapshotReadServiceIntegrationTests.cs`
- [presentation] `Modules/Products/tests/FoodDiary.Modules.Products.Presentation.Tests/ProductUsdaReferenceResponseTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/ProductImageTests.cs`
- [presentation] `Modules/Products/tests/FoodDiary.Modules.Products.Presentation.Tests/PublicProductsControllerTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/Nutrition/NutritionMappingCompatibilityTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/ProductInvariantTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/ProductRepositoryDefaultMethodTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/ProductMeasurementValueTests.cs`
- [application] `Modules/Products/tests/FoodDiary.Modules.Products.Application.Tests/ProductSearchSuggestionTests.cs`
- [domain] `Modules/Products/tests/FoodDiary.Modules.Products.Domain.Tests/ProductUnitQuantityTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
