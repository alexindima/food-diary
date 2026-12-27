---
id: generated.module.export
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Export

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Export/Application/FoodDiary.Modules.Export.Application.csproj`
- Business-module dependencies: Cycles, Meals, Users
- Abstraction-contract dependencies: Cycles, Meals, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Presentation.Api, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Export | `Cycles.Contracts` | `Modules/Export/Application/Services/CycleCsvGenerator.cs:3` |
| Export | `Cycles.Domain.Contracts` | `Modules/Export/Application/Services/CycleCsvGenerator.cs:4` |
| Export | `Meals.Contracts` | `Modules/Export/Application/Queries/ExportDiary/ExportDiaryQueryHandler.cs:2` |
| Export | `Users.Contracts` | `Modules/Export/Application/Commands/ConfirmCycleExport/ConfirmCycleExportCommandHandler.cs:6` |
| Export | `Users.Domain.Contracts` | `Modules/Export/Application/Queries/ExportDiary/ExportDiaryQueryHandler.cs:14` |

## Source Areas

- `Modules/Export/Application`
- `Modules/Export/Application.Abstractions`
- `Modules/Export/Infrastructure`
- `Modules/Export/Presentation`

## HTTP Surface

### ExportController

Source: `Modules/Export/Presentation/Controllers/ExportController.cs`

- `GET /api/v{version:apiVersion}/export/personal-data`
- `GET /api/v{version:apiVersion}/export/diary`
- `GET /api/v{version:apiVersion}/export/cycle`
- `POST /api/v{version:apiVersion}/export/cycle/sensitive/code`
- `POST /api/v{version:apiVersion}/export/cycle/sensitive`

### MailInboxExportController

Source: `Services/MailInbox/FoodDiary.MailInbox.Presentation/Features/Export/MailInboxExportController.cs`

- `GET /api/mail-inbox/export`
- `GET /api/mail-inbox/export/{id:guid}/mime`

## Boundary Health

- Role: read-composer
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: not yet enumerated
- Public contract files: 7
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 7
- Interfaces: 4
- DTO/read-model/projection types: 1
- Enums: 0
- Exported repository-shaped contracts: 1
- Contracts referencing domain entities: 0
- `class ExportInputLimits`
- `interface ICycleExportCodeDelivery`
- `interface ICycleExportCodeStore`
- `interface IDiaryPdfGenerator`
- `interface IDiaryPdfReportTextProvider`
- `record DiaryPdfReportTexts`
- `record ExportDiaryMealsReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 18 of 18 matching test files across 4 layers.
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/Authentication/SecretInputLimitValidatorTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [presentation] `Modules/Export/tests/FoodDiary.Modules.Export.Presentation.Tests/ExportControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ExportModuleExtractionTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/CsvFieldEscaperTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/Resources/DiaryPdfReportResourceTextProviderTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/CycleExportConfirmationTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/Resources/ResourceContractTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/CycleExportFailureTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/Services/CycleExportCodeDeliveryTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/ExportFeatureTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/Services/CycleExportCodeStoreTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/ExportPeriodBoundaryTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/Services/DiaryPdfChartAxisTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/ExportValidatorTests.cs`
- [infrastructure] `Modules/Export/tests/FoodDiary.Modules.Export.Infrastructure.Tests/Services/DiaryPdfGeneratorTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/PersonalDataExportTests.cs`
- [application] `Modules/Export/tests/FoodDiary.Modules.Export.Application.Tests/Time/UtcDateNormalizerTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
