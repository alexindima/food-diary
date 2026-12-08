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
- Public contract files: 28
- Observed external consumer groups: 7
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 34
- Interfaces: 15
- DTO/read-model/projection types: 1
- Enums: 0
- Exported repository-shaped contracts: 3
- Contracts referencing domain entities: 0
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
- `interface IPrivateImageUploadService`
- `interface IRecipeImagePromotionService`
- `record CleanupOrphanImagesCommand`
- `record ImageAssetReadModel`
- `record ImageCleanupCandidate`
- `record Invalid`
- `record PresignedUpload`
- `record ProcessOwnedImageDeletionsCommand`
- `record Refused`
- `record Removed`
- `record Resolved`
- `record Unresolved`
- `record Valid`
- ... 4 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/CleanupOrphanImagesCommandHandlerTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/FeatureErrorContractTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/ImagesFeatureTests.Publication.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/ImagesFeatureTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Application.Tests/ProcessOwnedImageDeletionsCommandHandlerTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/IdentifierCopyContractTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageAssetInvariantTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageAssetNormalizationTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageAssetPersistenceShapeTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImageLocationTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Domain.Tests/ImagesIdConversionTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/ImageAssetRepositoryIntegrationTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/ImageObjectDeletionOutboxMessageTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/ImageOutboxModelIntegrationTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/OutboxReplayStreamTests.cs`
- [integration] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.IntegrationTests/Integration/OwnedImageKeyProcessingIntegrationTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Integrations/ProviderOptionsTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Integrations/ProviderRegistrationTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageAssetCleanupBatchTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageAssetContentServiceTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageAssetResolutionTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/ImageMetadataSanitizerTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/S3ImageStorageServiceTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/S3ObjectStorageClientTests.cs`
- [behavioral-or-text-match] `Modules/Images/tests/FoodDiary.Modules.Images.Infrastructure.Tests/Services/UserProfileImageServiceTests.cs`
- [presentation] `Modules/Images/tests/FoodDiary.Modules.Images.Presentation.Tests/ImageHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ImagesModuleExtractionTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
