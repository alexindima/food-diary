---
id: generated.module.open-food-facts
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# OpenFoodFacts

## Graph

- Origin: extracted-project
- Extracted project: `Modules/OpenFoodFacts/Application/FoodDiary.Modules.OpenFoodFacts.Application.csproj`
- Business-module dependencies: none observed
- Abstraction-contract dependencies: none observed
- Business-module consumers: Products
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Products | `OpenFoodFacts.Contracts` | `Modules/Products/Application/SearchSuggestions/OpenFoodFactsProductSearchSuggestionProvider.cs:2` |

## Source Areas

- `Modules/OpenFoodFacts/Application`
- `Modules/OpenFoodFacts/Application.Abstractions`
- `Modules/OpenFoodFacts/Domain`
- `Modules/OpenFoodFacts/Infrastructure`
- `Modules/OpenFoodFacts/Infrastructure/Providers`
- `Modules/OpenFoodFacts/PersistenceModel`
- `Modules/OpenFoodFacts/Presentation`

## HTTP Surface

### OpenFoodFactsController

Source: `Modules/OpenFoodFacts/Presentation/Controllers/OpenFoodFactsController.cs`

- `GET /api/v{version:apiVersion}/open-food-facts/products/{barcode}`
- `GET /api/v{version:apiVersion}/open-food-facts/products`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: OpenFoodFactsProduct
- Public contract files: 5
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 5
- Interfaces: 4
- DTO/read-model/projection types: 0
- Enums: 0
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 0
- `interface IOpenFoodFactsProductCacheReadRepository`
- `interface IOpenFoodFactsProductCacheRepository`
- `interface IOpenFoodFactsProductCacheWriteRepository`
- `interface IOpenFoodFactsService`
- `record struct OpenFoodFactsBarcodeLookup`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 13 of 13 matching test files across 5 layers.
- [application] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Application.Tests/OpenFoodFactsFeatureTests.cs`
- [domain] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Domain.Tests/OpenFoodFactsAtomicNutritionTests.cs`
- [infrastructure] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Infrastructure.Tests/Integrations/OpenFoodFactsExternalFoodServiceTests.cs`
- [presentation] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Presentation.Tests/OpenFoodFactsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/OpenFoodFactsModuleExtractionTests.cs`
- [application] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Application.Tests/OpenFoodFactsValidatorTests.cs`
- [domain] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Domain.Tests/OpenFoodFactsProductTests.cs`
- [infrastructure] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Infrastructure.Tests/Integrations/ProviderOptionsTests.cs`
- [presentation] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Presentation.Tests/OpenFoodFactsHttpMappingsTests.cs`
- [domain] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Domain.Tests/OpenFoodFactsSearchCounterTests.cs`
- [infrastructure] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Infrastructure.Tests/Integrations/ProviderRegistrationTests.cs`
- [infrastructure] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [infrastructure] `Modules/OpenFoodFacts/tests/FoodDiary.Modules.OpenFoodFacts.Infrastructure.Tests/Services/OpenFoodFactsServiceTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
