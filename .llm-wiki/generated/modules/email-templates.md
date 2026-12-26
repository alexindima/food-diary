---
id: generated.module.email-templates
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# EmailTemplates

## Graph

- Origin: extracted-project
- Extracted project: `Modules/EmailTemplates/Application/FoodDiary.Modules.EmailTemplates.Application.csproj`
- Business-module dependencies: none observed
- Abstraction-contract dependencies: Users
- Business-module consumers: Admin, Billing, Dietologist, Identity
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| EmailTemplates | `Users.Domain.Contracts` | `Modules/EmailTemplates/Application/Commands/UpsertEmailTemplate/UpsertEmailTemplateCommandHandler.cs:7` |
| Admin | `EmailTemplates.Contracts` | `Modules/Admin/Application/Commands/SendBugAcknowledgements/SendBugAcknowledgementsCommandHandler.cs:1` |
| Billing | `EmailTemplates.Contracts` | `Modules/Billing/Application/Commands/SendCancellationConfirmations/SendCancellationConfirmationsCommandHandler.cs:9` |
| Dietologist | `EmailTemplates.Contracts` | `Modules/Dietologist/Application/Services/DietologistEmailSender.cs:2` |
| Identity | `EmailTemplates.Contracts` | `Modules/Identity/Application/Authentication/Services/EmailLoginCodeTemplate.cs:2` |

## Source Areas

- `Modules/EmailTemplates/Application`
- `Modules/EmailTemplates/Application.Abstractions`
- `Modules/EmailTemplates/Contracts`
- `Modules/EmailTemplates/Domain`
- `Modules/EmailTemplates/Infrastructure`
- `Modules/EmailTemplates/PersistenceModel`

## HTTP Surface

No literal attribute-routed controller was associated with this module.
## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: EmailTemplate
- Public contract files: 14
- Observed external consumer groups: 7
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 14
- Interfaces: 5
- DTO/read-model/projection types: 2
- Enums: 0
- Exported repository-shaped contracts: 4
- Contracts referencing domain entities: 2
- `IEmailTemplateReadRepository` references `EmailTemplate` in `Modules/EmailTemplates/Application.Abstractions/Common/IEmailTemplateReadRepository.cs`
- `IEmailTemplateWriteRepository` references `EmailTemplate` in `Modules/EmailTemplates/Application.Abstractions/Common/IEmailTemplateWriteRepository.cs`
- `interface IEmailTemplateProvider`
- `interface IEmailTemplateReadModelRepository`
- `interface IEmailTemplateReadRepository`
- `interface IEmailTemplateRepository`
- `interface IEmailTemplateWriteRepository`
- `record EmailTemplateContent`
- `record EmailTemplateReadModel`
- `record EmailTemplateRevisionReadModel`
- `record GetActiveEmailTemplateQuery`
- `record GetEmailTemplatePageQuery`
- `record GetEmailTemplateRevisionsQuery`
- `record GetEmailTemplatesQuery`
- `record ResolveEmailTemplateQuery`
- `record UpsertEmailTemplateCommand`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 6 of 6 matching test files across 5 layers.
- [application] `Modules/EmailTemplates/tests/FoodDiary.Modules.EmailTemplates.Application.Tests/EmailTemplateQueryContractTests.cs`
- [domain] `Modules/EmailTemplates/tests/FoodDiary.Modules.EmailTemplates.Domain.Tests/EmailTemplateInvariantTests.cs`
- [integration] `Modules/EmailTemplates/tests/FoodDiary.Modules.EmailTemplates.Infrastructure.IntegrationTests/Integration/EmailTemplateProjectionTests.cs`
- [infrastructure] `Modules/EmailTemplates/tests/FoodDiary.Modules.EmailTemplates.Infrastructure.Tests/EmailTemplateProviderTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/EmailTemplatesOwnershipTests.cs`
- [infrastructure] `Modules/EmailTemplates/tests/FoodDiary.Modules.EmailTemplates.Infrastructure.Tests/EmailTemplatesRegistrationTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
