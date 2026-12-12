---
id: generated.module.recipe-community
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# RecipeCommunity

## Graph

- Origin: extracted-project
- Extracted project: `Modules/RecipeCommunity/Application/FoodDiary.Modules.RecipeCommunity.Application.csproj`
- Business-module dependencies: Notifications, Recipes, Users
- Abstraction-contract dependencies: Notifications, Recipes, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| RecipeCommunity | `Notifications.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:4` |
| RecipeCommunity | `Recipes.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:6` |
| RecipeCommunity | `Recipes.Domain.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:1` |
| RecipeCommunity | `Users.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:8` |
| RecipeCommunity | `Users.Domain.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:11` |

## Source Areas

- `Modules/RecipeCommunity/Application`
- `Modules/RecipeCommunity/Application.Abstractions`
- `Modules/RecipeCommunity/Domain`
- `Modules/RecipeCommunity/Infrastructure`
- `Modules/RecipeCommunity/PersistenceModel`
- `Modules/RecipeCommunity/Presentation`
- `Modules/RecipeCommunity/Presentation/RecipeComments`
- `Modules/RecipeCommunity/Presentation/RecipeLikes`

## HTTP Surface

### RecipeCommentsController

Source: `Modules/RecipeCommunity/Presentation/RecipeComments/Controllers/RecipeCommentsController.cs`

- `GET /api/v{version:apiVersion}/recipes/{recipeId:guid}/comments`
- `POST /api/v{version:apiVersion}/recipes/{recipeId:guid}/comments`
- `PATCH /api/v{version:apiVersion}/recipes/{recipeId:guid}/comments/{commentId:guid}`
- `DELETE /api/v{version:apiVersion}/recipes/{recipeId:guid}/comments/{commentId:guid}`

### RecipeLikesController

Source: `Modules/RecipeCommunity/Presentation/RecipeLikes/Controllers/RecipeLikesController.cs`

- `POST /api/v{version:apiVersion}/recipes/{recipeId:guid}/likes/toggle`
- `GET /api/v{version:apiVersion}/recipes/{recipeId:guid}/likes`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: RecipeComment, RecipeLike
- Public contract files: 9
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 9
- Interfaces: 7
- DTO/read-model/projection types: 1
- Enums: 0
- Exported repository-shaped contracts: 7
- Contracts referencing domain entities: 4
- `IRecipeCommentReadRepository` references `RecipeComment` in `Modules/RecipeCommunity/Application.Abstractions/RecipeComments/Common/IRecipeCommentReadRepository.cs`
- `IRecipeCommentWriteRepository` references `RecipeComment` in `Modules/RecipeCommunity/Application.Abstractions/RecipeComments/Common/IRecipeCommentWriteRepository.cs`
- `IRecipeLikeReadRepository` references `RecipeLike` in `Modules/RecipeCommunity/Application.Abstractions/RecipeLikes/Common/IRecipeLikeReadRepository.cs`
- `IRecipeLikeWriteRepository` references `RecipeLike` in `Modules/RecipeCommunity/Application.Abstractions/RecipeLikes/Common/IRecipeLikeWriteRepository.cs`
- `class RecipeCommentErrors`
- `interface IRecipeCommentReadModelRepository`
- `interface IRecipeCommentReadRepository`
- `interface IRecipeCommentRepository`
- `interface IRecipeCommentWriteRepository`
- `interface IRecipeLikeReadRepository`
- `interface IRecipeLikeRepository`
- `interface IRecipeLikeWriteRepository`
- `record RecipeCommentReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 12 of 12 matching test files across 4 layers.
- [application] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Domain.Tests/IdentifierCopyContractTests.cs`
- [presentation] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Presentation.Tests/RecipeCommentHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/RecipeCommunityModuleExtractionTests.cs`
- [application] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Application.Tests/RecipeComments/RecipeCommentsFeatureTests.cs`
- [domain] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Domain.Tests/RecipeCommentInvariantTests.cs`
- [presentation] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Presentation.Tests/RecipeCommentsControllerTests.cs`
- [application] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Application.Tests/RecipeComments/RecipeCommentsValidatorTests.cs`
- [domain] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Domain.Tests/RecipeCommunityIdConversionTests.cs`
- [presentation] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Presentation.Tests/RecipeLikeHttpMappingsTests.cs`
- [application] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Application.Tests/RecipeLikes/RecipeLikesFeatureTests.cs`
- [domain] `Modules/RecipeCommunity/tests/FoodDiary.Modules.RecipeCommunity.Domain.Tests/RecipeLikeValidationTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
