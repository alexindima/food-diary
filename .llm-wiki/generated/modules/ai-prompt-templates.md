---
id: generated.module.ai-prompt-templates
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# AiPromptTemplates

## Graph

- Origin: extracted-project
- Extracted project: `Modules/AiPromptTemplates/Application/FoodDiary.Modules.AiPromptTemplates.Application.csproj`
- Business-module dependencies: none observed
- Abstraction-contract dependencies: Users
- Business-module consumers: Admin, Ai
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| AiPromptTemplates | `Users.Domain.Contracts` | `Modules/AiPromptTemplates/Application/Commands/UpsertAiPrompt/UpsertAiPromptCommandHandler.cs:6` |
| Admin | `AiPromptTemplates.Contracts` | `Modules/Admin/Application/Commands/UpsertAdminAiPrompt/UpsertAdminAiPromptCommandHandler.cs:1` |
| Ai | `AiPromptTemplates.Contracts` | `Modules/Ai/Application/Commands/GenerateAssistantReply/GenerateAssistantReplyCommandHandler.cs:7` |

## Source Areas

- `Modules/AiPromptTemplates/Application`
- `Modules/AiPromptTemplates/Application.Abstractions`
- `Modules/AiPromptTemplates/Contracts`
- `Modules/AiPromptTemplates/Domain`
- `Modules/AiPromptTemplates/Infrastructure`
- `Modules/AiPromptTemplates/PersistenceModel`

## HTTP Surface

No literal attribute-routed controller was associated with this module.
## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: AiPromptTemplate
- Public contract files: 14
- Observed external consumer groups: 5
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 14
- Interfaces: 3
- DTO/read-model/projection types: 2
- Enums: 0
- Exported repository-shaped contracts: 2
- Contracts referencing domain entities: 1
- `IAiPromptTemplateWriteRepository` references `AiPromptTemplate` in `Modules/AiPromptTemplates/Application.Abstractions/Common/IAiPromptTemplateWriteRepository.cs`
- `class AiPromptCatalog`
- `class AiPromptCatalog`
- `class AiPromptCatalog`
- `class AiPromptCatalog`
- `interface IAiPromptProvider`
- `interface IAiPromptTemplateReadModelRepository`
- `interface IAiPromptTemplateWriteRepository`
- `record AiPromptRevisionReadModel`
- `record AiPromptTemplateReadModel`
- `record GetAiPromptRevisionsQuery`
- `record GetAiPromptScenarioTemplatesQuery`
- `record GetAiPromptTemplatesQuery`
- `record ResolveAiPromptQuery`
- `record UpsertAiPromptCommand`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 9 of 9 matching test files across 4 layers.
- [application] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Application.Tests/AiPromptAdministrationServiceTests.cs`
- [domain] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Domain.Tests/AiPromptTemplateIdTests.cs`
- [infrastructure] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Infrastructure.Tests/AiPromptProviderTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AiPromptTemplatesOwnershipTests.cs`
- [application] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Application.Tests/AiPromptCatalogTests.cs`
- [domain] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Domain.Tests/AiPromptTemplateInvariantTests.cs`
- [infrastructure] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Infrastructure.Tests/AiPromptTemplatesDbContextTests.cs`
- [application] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Application.Tests/OwnerRequestTransactionTests.cs`
- [domain] `Modules/AiPromptTemplates/tests/FoodDiary.Modules.AiPromptTemplates.Domain.Tests/AiPromptVersionOverflowTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
