---
id: generated.module.ai
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Ai

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Ai/Application/FoodDiary.Modules.Ai.Application.csproj`
- Business-module dependencies: AiPromptTemplates, Images, Users
- Abstraction-contract dependencies: AiPromptTemplates, Images, Users
- Business-module consumers: Admin, Meals, WeeklyCheckIn
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Ai | `AiPromptTemplates.Contracts` | `Modules/Ai/Application/Commands/GenerateAssistantReply/GenerateAssistantReplyCommandHandler.cs:7` |
| Ai | `Images.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:3` |
| Ai | `Images.Service.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:11` |
| Ai | `Users.Contracts` | `Modules/Ai/Application/Commands/GenerateAssistantReply/GenerateAssistantReplyCommandHandler.cs:9` |
| Ai | `Users.Domain.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:4` |
| Admin | `Ai.Contracts` | `Modules/Admin/Application/Commands/TestAdminAiPrompt/TestAdminAiPromptCommandHandler.cs:3` |
| Meals | `Ai.Contracts` | `Modules/Meals/Application/Commands/CreateMealFromRecognition/CreateMealFromRecognitionCommandHandler.cs:3` |
| WeeklyCheckIn | `Ai.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/PrepareWeeklyReport/PrepareWeeklyReportCommandHandler.cs:2` |

## Source Areas

- `Modules/Ai/Application`
- `Modules/Ai/Application.Abstractions`
- `Modules/Ai/Domain`
- `Modules/Ai/Infrastructure`
- `Modules/Ai/Infrastructure/Providers`
- `Modules/Ai/PersistenceModel`
- `Modules/Ai/Presentation`

## HTTP Surface

### AiFoodController

Source: `Modules/Ai/Presentation/Controllers/AiFoodController.cs`

- `POST /api/v{version:apiVersion}/ai/food/recipe-import`
- `POST /api/v{version:apiVersion}/ai/food/vision`
- `POST /api/v{version:apiVersion}/ai/food/text`
- `POST /api/v{version:apiVersion}/ai/food/nutrition`

### AiUsageController

Source: `Modules/Ai/Presentation/Controllers/AiUsageController.cs`

- `GET /api/v{version:apiVersion}/ai/usage/me`

### FoodRecognitionController

Source: `Modules/Ai/Presentation/Controllers/FoodRecognitionController.cs`

- `POST /api/v{version:apiVersion}/ai/food/recognitions`
- `GET /api/v{version:apiVersion}/ai/food/recognitions/{id:guid}`
- `DELETE /api/v{version:apiVersion}/ai/food/recognitions/{id:guid}`
- `GET /api/v{version:apiVersion}/ai/food/recognitions`
- `GET /api/v{version:apiVersion}/ai/food/recognitions/page`

### RecipeVideoImportController

Source: `Modules/Ai/Presentation/Recipes/Controllers/RecipeVideoImportController.cs`

- `POST /api/v{version:apiVersion}/ai/food/recipe-import/video`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: assembly-isolated
- Declared owned entities: AiUsage, AiQuotaPeriod, AiQuotaReservation
- Public contract files: 39
- Observed external consumer groups: 6
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 42
- Interfaces: 13
- DTO/read-model/projection types: 6
- Enums: 1
- Exported repository-shaped contracts: 2
- Contracts referencing domain entities: 0
- `class AiErrors`
- `class AiOperationContext`
- `class AiPromptDraftValidation`
- `class AssistantReplyFormat`
- `class FoodRecognitionClaim`
- `class FoodRecognitionPolicy`
- `class FoodRecognitionResult`
- `class Pending`
- `class Ready`
- `class RecipeSourceUrlPolicy`
- `class Unusable`
- `class WeeklyQualityFormat`
- `class WeeklyReportFormat`
- `enum AiQuotaReservationStatus`
- `interface IAiPromptPreviewRenderer`
- `interface IAiQuotaBalanceQuery`
- `interface IAiQuotaReleaseReader`
- `interface IAiQuotaRepository`
- `interface IAiUsageQuery`
- `interface IAssistantClient`
- `interface IFoodRecognitionJobReader`
- `interface IFoodRecognitionJobStore`
- `interface IOpenAiFoodClient`
- `interface IOpenAiFoodService`
- `interface IRecipeSourceReader`
- `interface IRecipeVideoProcessor`
- `interface IWeeklyAnalysisClient`
- `record AiPromptOverride`
- `record AiProviderTokenBudget`
- `record AiQuotaReservationRequest`
- ... 12 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 67 matching test files across 7 layers.
- [application] `Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/Ai/AiPromptWorkbenchTests.cs`
- [domain] `Modules/Ai/tests/FoodDiary.Modules.Ai.Domain.Tests/AiIdConversionTests.cs`
- [infrastructure] `Modules/Ai/tests/FoodDiary.Modules.Ai.Infrastructure.Tests/Diagnostics/AiQuotaTelemetryTests.cs`
- [presentation] `Modules/Ai/tests/FoodDiary.Modules.Ai.Presentation.Tests/AiFoodControllerTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/AiQuotaAccountingIntegrationTests.cs`
- [other] `Tooling/tests/FoodDiary.Analyzers.Tests/AiTokenSumAnalyzerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AiModuleExtractionTests.cs`
- [application] `Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/Ai/AiValidatorsTests.cs`
- [domain] `Modules/Ai/tests/FoodDiary.Modules.Ai.Domain.Tests/AiTokenUsageTests.cs`
- [infrastructure] `Modules/Ai/tests/FoodDiary.Modules.Ai.Infrastructure.Tests/Integrations/ProviderOptionsTests.cs`
- [presentation] `Modules/Ai/tests/FoodDiary.Modules.Ai.Presentation.Tests/AiHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/AiQuotaRepositoryIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AiNamespaceTests.cs`
- [application] `Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/Ai/AssistantOutputTests.cs`
- [domain] `Modules/Ai/tests/FoodDiary.Modules.Ai.Domain.Tests/Domain/AiUsageInvariantTests.cs`
- [infrastructure] `Modules/Ai/tests/FoodDiary.Modules.Ai.Infrastructure.Tests/Integrations/ProviderRegistrationTests.cs`
- [presentation] `Modules/Ai/tests/FoodDiary.Modules.Ai.Presentation.Tests/FoodRecognitionListControllerTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/AiUsageReportIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AiProjectLayoutTests.cs`
- [application] `Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/Ai/AssistantReplyTests.cs`
- [domain] `Modules/Ai/tests/FoodDiary.Modules.Ai.Domain.Tests/FoodRecognitionLifecycleTests.cs`
- [infrastructure] `Modules/Ai/tests/FoodDiary.Modules.Ai.Infrastructure.Tests/Persistence/AiDbContextTests.cs`
- [presentation] `Modules/Ai/tests/FoodDiary.Modules.Ai.Presentation.Tests/FoodRecognitionNotifierTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/AiUsageRepositoryIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AiPromptTemplatesOwnershipTests.cs`
- [application] `Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/Ai/FoodRecognitionCompletionTests.cs`
- [domain] `Modules/Ai/tests/FoodDiary.Modules.Ai.Domain.Tests/IdentifierCopyContractTests.cs`
- [infrastructure] `Modules/Ai/tests/FoodDiary.Modules.Ai.Infrastructure.Tests/Persistence/AiQuotaRepositoryTests.cs`
- [presentation] `Modules/Ai/tests/FoodDiary.Modules.Ai.Presentation.Tests/RecipeImportHttpMappingsTests.cs`
- [application] `Modules/Ai/tests/FoodDiary.Modules.Ai.Application.Tests/Ai/FoodRecognitionResultReaderTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
