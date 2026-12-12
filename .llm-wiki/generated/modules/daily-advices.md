---
id: generated.module.daily-advices
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# DailyAdvices

## Graph

- Origin: extracted-project
- Extracted project: `Modules/DailyAdvices/Application/FoodDiary.Modules.DailyAdvices.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Admin, Dashboard
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| DailyAdvices | `Users.Contracts` | `Modules/DailyAdvices/Application/Queries/GetDailyAdvice/GetDailyAdviceQueryHandler.cs:7` |
| DailyAdvices | `Users.Domain.Contracts` | `Modules/DailyAdvices/Application/Queries/GetDailyAdvice/GetDailyAdviceQueryHandler.cs:9` |
| Admin | `DailyAdvices.Contracts` | `Modules/Admin/Application/Commands/DeleteAdminDailyAdviceGroup/DeleteAdminDailyAdviceGroupCommandHandler.cs:3` |
| Dashboard | `DailyAdvices.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:12` |

## Source Areas

- `Modules/DailyAdvices/Application`
- `Modules/DailyAdvices/Application.Abstractions`
- `Modules/DailyAdvices/Contracts`

## HTTP Surface

No literal attribute-routed controller was associated with this module.
## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: DailyAdvice
- Public contract files: 16
- Observed external consumer groups: 5
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 16
- Interfaces: 2
- DTO/read-model/projection types: 4
- Enums: 0
- Exported repository-shaped contracts: 2
- Contracts referencing domain entities: 1
- `IDailyAdviceWriteRepository` references `DailyAdvice` in `Modules/DailyAdvices/Application.Abstractions/Common/IDailyAdviceWriteRepository.cs`
- `class DailyAdviceErrors`
- `interface IDailyAdviceReadModelRepository`
- `interface IDailyAdviceWriteRepository`
- `record DailyAdviceGroupModel`
- `record DailyAdviceImportItem`
- `record DailyAdviceImportModel`
- `record DailyAdviceModel`
- `record DailyAdvicePairImportItem`
- `record DailyAdviceReadModel`
- `record DeleteDailyAdviceGroupCommand`
- `record GetDailyAdviceGroupsQuery`
- `record GetDailyAdviceQuery`
- `record GetDailyAdvicesForAdministrationQuery`
- `record ImportDailyAdvicePairsCommand`
- `record ImportDailyAdvicesCommand`
- `record UpdateDailyAdviceGroupCommand`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 11 of 11 matching test files across 4 layers.
- [application] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Application.Tests/DailyAdviceErrorContractTests.cs`
- [domain] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Domain.Tests/DailyAdviceIdContractTests.cs`
- [infrastructure] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/DailyAdvicesModuleExtractionTests.cs`
- [application] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Application.Tests/DailyAdviceGroupTests.cs`
- [domain] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Domain.Tests/DailyAdviceInvariantTests.cs`
- [application] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Application.Tests/DailyAdvicePairImportValidationTests.cs`
- [domain] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Domain.Tests/IdentifierCopyContractTests.cs`
- [application] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Application.Tests/DailyAdvicesFeatureTests.cs`
- [application] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Application.Tests/ImportDailyAdvicesTests.cs`
- [application] `Modules/DailyAdvices/tests/FoodDiary.Modules.DailyAdvices.Application.Tests/Queries/GetDailyAdviceQueryValidatorTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
