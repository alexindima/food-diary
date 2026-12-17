---
id: generated.module.images
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Images

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Images/Application/FoodDiary.Modules.Images.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Ai, Meals, Products, Recipes
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Images | `Users.Contracts` | `Modules/Images/Application/Commands/ConfirmUpload/ConfirmImageUploadCommandHandler.cs:2` |
| Images | `Users.Domain.Contracts` | `Modules/Images/Application/Commands/ConfirmUpload/ConfirmImageUploadCommandHandler.cs:9` |
| Ai | `Images.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:3` |
| Ai | `Images.Service.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:11` |
| Meals | `Images.Contracts` | `Modules/Meals/Application/Commands/CreateMeal/CreateMealValues.cs:2` |
| Meals | `Images.Service.Contracts` | `Modules/Meals/Application/Commands/CreateMeal/CreateMealCommandHandler.cs:8` |
| Products | `Images.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductValues.cs:3` |
| Products | `Images.Service.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductCommandHandler.cs:7` |
| Recipes | `Images.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeValues.cs:1` |
| Recipes | `Images.Service.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:7` |
| Users | `Images.Contracts` | `Modules/Users/Application/Commands/UpdateUser/UpdateUserCommandHandler.cs:3` |

## Source Areas

- `Modules/Images/Application`
- `Modules/Images/Application.Abstractions`
- `Modules/Images/Contracts`
- `Modules/Images/Domain`
- `Modules/Images/Infrastructure`
- `Modules/Images/Infrastructure/Providers`
- `Modules/Images/PersistenceModel`
- `Modules/Images/Presentation`
- `Modules/Images/Service.Contracts`

## HTTP Surface

### ImagesController

Source: `Modules/Images/Presentation/Controllers/ImagesController.cs`

- `POST /api/v{version:apiVersion}/images/upload-url`
- `POST /api/v{version:apiVersion}/images/{assetId:guid}/confirm`
- `GET /api/v{version:apiVersion}/images/{assetId:guid}/content`
- `DELETE /api/v{version:apiVersion}/images/{assetId:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: ImageAsset, ImageObjectDeletionOutboxMessage
- Public contract files: 30
- Observed external consumer groups: 7
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 36
- Interfaces: 16
- DTO/read-model/projection types: 1
- Enums: 0
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 2
- `IImageAssetReadRepository` references `ImageAsset` in `Modules/Images/Application.Abstractions/Common/IImageAssetReadRepository.cs`
- `IImageAssetWriteRepository` references `ImageAsset` in `Modules/Images/Application.Abstractions/Common/IImageAssetWriteRepository.cs`
- `class ImageAssetIdParser`
- `class ImageAssetResolver`
- `class ImageErrors`
- `class ImageObjectDeletionOutboxExtensions`
- `interface IImageAssetAccessService`
- `interface IImageAssetCleanupBatch`
- `interface IImageAssetCleanupService`
- `interface IImageAssetContentService`
- `interface IImageAssetOwnershipService`
- `interface IImageAssetReadRepository`
- `interface IImageAssetRepository`
- `interface IImageAssetUsageQuery`
- `interface IImageAssetWriteRepository`
- `interface IImageConfirmationTransactionRunner`
- `interface IImageObjectDeletionOutbox`
- `interface IImageObjectDeletionOutboxProcessor`
- `interface IImageStorageService`
- `interface IOwnedImageAssetCleanupService`
- `interface IPrivateImageUploadService`
- `interface IRecipeImagePromotionService`
- `record CleanupOrphanImagesCommand`
- `record ImageAssetReadModel`
- `record ImageCleanupCandidate`
- `record ImageCleanupResult`
- `record Invalid`
- `record PresignedUpload`
- `record ProcessOwnedImageDeletionsCommand`
- `record Refused`
- `record Removed`
- `record Resolved`
- ... 6 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 28 of 28 matching test files across 6 layers.
- [application] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/CleanupOrphanImagesCommandHandlerTests.cs`
- [domain] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/IdentifierCopyContractTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/ImageAssetRepositoryIntegrationTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Integrations/ProviderOptionsTests.cs`
- [presentation] `Modules/Images/tests/FoodDiary.Modules.Images.Presentation.Tests/ImageHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ImageStorageTransactionBoundaryTests.cs`
- [application] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/FeatureErrorContractTests.cs`
- [domain] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageAssetInvariantTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/ImageObjectDeletionOutboxMessageTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Integrations/ProviderRegistrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ImagesModuleExtractionTests.cs`
- [application] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/ImagesFeatureTests.Publication.cs`
- [domain] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageAssetNormalizationTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/ImageOutboxModelIntegrationTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageAssetCleanupBatchTests.cs`
- [application] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/ImagesFeatureTests.cs`
- [domain] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageAssetPersistenceShapeTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/OutboxReplayStreamTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageAssetContentServiceTests.cs`
- [application] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/ProcessOwnedImageDeletionsCommandHandlerTests.cs`
- [domain] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageLocationTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/OwnedImageKeyProcessingIntegrationTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageAssetResolutionTests.cs`
- [domain] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImagesIdConversionTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageMetadataSanitizerTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/S3ImageStorageServiceTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/S3ObjectStorageClientTests.cs`
- [infrastructure] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/UserProfileImageServiceTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
