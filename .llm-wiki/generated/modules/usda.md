---
id: generated.module.usda
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Usda

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Usda/Application/FoodDiary.Modules.Usda.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Products, Users
- Business-module consumers: Meals, Products
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Usda | `Products.Domain.Contracts` | `Modules/Usda/Application/Commands/LinkProductToUsdaFood/LinkProductToUsdaFoodCommandHandler.cs:1` |
| Usda | `Users.Contracts` | `Modules/Usda/Application/Commands/LinkProductToUsdaFood/LinkProductToUsdaFoodCommandHandler.cs:7` |
| Usda | `Users.Domain.Contracts` | `Modules/Usda/Application/Commands/LinkProductToUsdaFood/LinkProductToUsdaFoodCommandHandler.cs:8` |
| Meals | `Usda.Contracts` | `Modules/Meals/Application/DependencyInjection.cs:1` |
| Products | `Usda.Contracts` | `Modules/Products/Application/DependencyInjection.cs:1` |

## Source Areas

- `Modules/Usda/Application`
- `Modules/Usda/Application.Abstractions`
- `Modules/Usda/Contracts`
- `Modules/Usda/Domain`
- `Modules/Usda/Infrastructure/Providers`
- `Modules/Usda/PersistenceModel`
- `Modules/Usda/Presentation`

## HTTP Surface

### UsdaController

Source: `Modules/Usda/Presentation/Controllers/UsdaController.cs`

- `GET /api/v{version:apiVersion}/usda/foods`
- `GET /api/v{version:apiVersion}/usda/foods/{fdcId:int}`
- `PUT /api/v{version:apiVersion}/usda/products/{productId:guid}/link`
- `DELETE /api/v{version:apiVersion}/usda/products/{productId:guid}/link`
- `GET /api/v{version:apiVersion}/usda/daily-micronutrients`

## Boundary Health

- Role: reference-data-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: DailyReferenceValue, UsdaFood, UsdaFoodNutrient, UsdaFoodPortion, UsdaNutrient
- Public contract files: 22
- Observed external consumer groups: 5
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 22
- Interfaces: 7
- DTO/read-model/projection types: 13
- Enums: 0
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 1
- `IUsdaFoodReadRepository` references `DailyReferenceValue`, `UsdaFood`, `UsdaFoodNutrient`, `UsdaFoodPortion` in `Modules/Usda/Application.Abstractions/Common/IUsdaFoodReadRepository.cs`
- `class UsdaErrors`
- `interface IUsdaCatalogReadService`
- `interface IUsdaFoodReadModelRepository`
- `interface IUsdaFoodReadRepository`
- `interface IUsdaFoodRepository`
- `interface IUsdaFoodSearchService`
- `interface IUsdaMealNutritionReadService`
- `interface IUsdaProductLinkService`
- `record DailyMicronutrientModel`
- `record DailyMicronutrientSummaryModel`
- `record HealthAreaScoreModel`
- `record HealthAreaScoresModel`
- `record MicronutrientModel`
- `record SearchUsdaFoodsQuery`
- `record UsdaCatalogFoodModel`
- `record UsdaDailyReferenceValueReadModel`
- `record UsdaFoodDetailModel`
- `record UsdaFoodModel`
- `record UsdaFoodPortionModel`
- `record UsdaFoodReadModel`
- `record UsdaMealProductNutritionReadModel`
- `record UsdaNutrientReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 26 of 26 matching test files across 6 layers.
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/Usda/tests/FoodDiary.Modules.Usda.Domain.Tests/HealthAreaScoreBoundaryTests.cs`
- [infrastructure] `Modules/Usda/tests/FoodDiary.Modules.Usda.Infrastructure.Tests/Integrations/ProviderOptionsTests.cs`
- [presentation] `Modules/Usda/tests/FoodDiary.Modules.Usda.Presentation.Tests/UsdaHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/UsdaCatalogImportIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/UsdaModuleExtractionTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/MixedMicronutrientSourceTests.cs`
- [domain] `Modules/Usda/tests/FoodDiary.Modules.Usda.Domain.Tests/ReferenceDataInvariantTests.cs`
- [infrastructure] `Modules/Usda/tests/FoodDiary.Modules.Usda.Infrastructure.Tests/Integrations/ProviderRegistrationTests.cs`
- [presentation] `Modules/Usda/tests/FoodDiary.Modules.Usda.Presentation.Tests/UsdaProviderPolicyTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/UsdaDataSeederIntegrationTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/ProviderCacheRefreshTests.cs`
- [domain] `Modules/Usda/tests/FoodDiary.Modules.Usda.Domain.Tests/UsdaFoodPersistenceShapeTests.cs`
- [infrastructure] `Modules/Usda/tests/FoodDiary.Modules.Usda.Infrastructure.Tests/Integrations/UsdaExternalFoodServiceTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/UsdaReferenceMigrationIntegrationTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/UsdaCatalogReadServiceTests.cs`
- [domain] `Modules/Usda/tests/FoodDiary.Modules.Usda.Domain.Tests/ValueObjects/AdditionalValueObjectsInvariantTestsHealthAreaTests.cs`
- [infrastructure] `Modules/Usda/tests/FoodDiary.Modules.Usda.Infrastructure.Tests/Services/UsdaFoodDetailCacheTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/UsdaFeatureTests.cs`
- [domain] `Modules/Usda/tests/FoodDiary.Modules.Usda.Domain.Tests/ValueObjects/SecondPassDomainHardeningTestsHealthAreaTests.cs`
- [infrastructure] `Modules/Usda/tests/FoodDiary.Modules.Usda.Infrastructure.Tests/Services/UsdaFoodSearchServiceTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/UsdaProviderBudgetTests.cs`
- [infrastructure] `Platform/tests/FoodDiary.Infrastructure.Tests/Services/UsdaCatalogImportValidationTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/UsdaProviderReferenceTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/UsdaQueryHandlerTests.cs`
- [application] `Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/UsdaValidatorTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
