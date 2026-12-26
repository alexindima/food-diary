# USDA Logical Module Guidelines

## Boundary

- Own USDA application flows, provider/persistence ports, cross-module models, EF mappings, repository adapter, and focused application tests.
- Own USDA HTTP requests, provider DTO mapping, timeout, cancellation, in-memory detail cache and API-key options in Infrastructure/Providers. Hosts call AddUsdaProvider; shared HTTP/URI helpers remain in Integrations.
- Keep USDA reference-data entities in the module Domain. Products retains a scalar external UsdaFdcId, validated by the USDA owner against local reference data or the provider. It has no FK to the incomplete local reference catalog (ADR 0053). Do not add a reverse Domain dependency or runtime reference-table writes.
- Keep `FoodDiaryDbContext`, migrations, and snapshot central. Register mappings explicitly with `ApplyUsdaPersistenceModel`.

## Verification

- `dotnet test Modules/Usda/tests/FoodDiary.Modules.Usda.Application.Tests/FoodDiary.Modules.Usda.Application.Tests.csproj`
- `dotnet test Modules/Usda/tests/FoodDiary.Modules.Usda.Infrastructure.Tests/FoodDiary.Modules.Usda.Infrastructure.Tests.csproj`
- `dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj`

## Error ownership

Feature error factories belong to their existing owner contracts; call them directly.
The corresponding central Errors facades are retired. Preserve exact codes, messages,
kinds and parameter formatting. Reference the owner explicitly; this grants no foreign
repository or aggregate capability. See docs/ai/feature-error-retirement.md.

## Consumer boundary

Products uses Contracts for USDA search, suggestions and product links.
ReadModel.Composition implements the USDA-owned `IUsdaMealNutritionReadService`
directly over MealItems and Products. Keep consumer access checks and the daily
item limit in USDA Application. Meals needs no USDA references.
Contracts imports Mediator, Results and scalar Products/Users contracts.

USDA owns a five-entity runtime read context. Its repository receives only owned
sets for food, nutrient links, portions and reference values; nutrient navigation
stays within the model. Central import and migrations remain (ADR 0040).

All module projects and tests use `FoodDiary.Modules.Usda.<Project>` identities and namespaces matching physical folders. Projects are siblings, including Application.Abstractions and PersistenceModel. Namespace changes preserve database schema, historical migration metadata, HTTP payloads and runtime behavior.
