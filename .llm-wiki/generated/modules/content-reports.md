---
id: generated.module.content-reports
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# ContentReports

## Graph

- Origin: extracted-project
- Extracted project: `Modules/ContentReports/Application/FoodDiary.Modules.ContentReports.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Admin
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| ContentReports | `Users.Contracts` | `Modules/ContentReports/Application/Commands/CreateContentReport/CreateContentReportCommandHandler.cs:6` |
| ContentReports | `Users.Domain.Contracts` | `Modules/ContentReports/Application/Commands/CreateContentReport/CreateContentReportCommandHandler.cs:9` |
| Admin | `ContentReports.Contracts` | `Modules/Admin/Application/Commands/DismissContentReport/DismissContentReportCommandHandler.cs:3` |
| Admin | `ContentReports.Domain.Contracts` | `Modules/Admin/Application/Commands/DismissContentReport/DismissContentReportCommandHandler.cs:1` |

## Source Areas

- `Modules/ContentReports/Application`
- `Modules/ContentReports/Application.Abstractions`
- `Modules/ContentReports/Presentation`

## HTTP Surface

### ContentReportsController

Source: `Modules/ContentReports/Presentation/Controllers/ContentReportsController.cs`

- `POST /api/v{version:apiVersion}/reports`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: ContentReport
- Public contract files: 3
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 3
- Interfaces: 3
- DTO/read-model/projection types: 0
- Enums: 0
- Exported repository-shaped contracts: 2
- Contracts referencing domain entities: 1
- `IContentReportWriteRepository` references `ContentReport` in `Modules/ContentReports/Application.Abstractions/Common/IContentReportWriteRepository.cs`
- `interface IContentReportReadModelRepository`
- `interface IContentReportTargetReadService`
- `interface IContentReportWriteRepository`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 9 of 9 matching test files across 5 layers.
- [application] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Application.Tests/ContentReportModerationTests.cs`
- [domain] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Domain.Tests/ContentReportContractTests.cs`
- [infrastructure] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Infrastructure.Tests/ContentReportsInfrastructureTests.cs`
- [presentation] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Presentation.Tests/ContentReportHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/ContentReportsModuleExtractionTests.cs`
- [application] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Application.Tests/ContentReportsFeatureTests.cs`
- [domain] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Domain.Tests/IdentifierCopyContractTests.cs`
- [application] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Application.Tests/ContentReportsValidatorTests.cs`
- [domain] `Modules/ContentReports/tests/FoodDiary.Modules.ContentReports.Domain.Tests/ReportTargetTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
