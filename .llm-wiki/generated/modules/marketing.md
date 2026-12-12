---
id: generated.module.marketing
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Marketing

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Marketing/Application/FoodDiary.Modules.Marketing.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Billing
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Marketing | `Users.Contracts` | `Modules/Marketing/Application/Commands/RecordMarketingAttribution/RecordMarketingAttributionCommandHandler.cs:9` |
| Marketing | `Users.Domain.Contracts` | `Modules/Marketing/Application/Commands/RecordMarketingAttribution/RecordMarketingAttributionCommand.cs:1` |
| Billing | `Marketing.Contracts` | `Modules/Billing/Application/Commands/ProcessBillingWebhook/BillingWebhookPremiumRoleSyncer.cs:2` |

## Source Areas

- `Modules/Marketing/Application`
- `Modules/Marketing/Application.Abstractions`
- `Modules/Marketing/Contracts`
- `Modules/Marketing/Presentation`

## HTTP Surface

### MarketingAttributionController

Source: `Modules/Marketing/Presentation/Controllers/MarketingAttributionController.cs`

- `POST /api/v{version:apiVersion}/marketing/attribution-events`
- `POST /api/v{version:apiVersion}/marketing/attribution-events/signup`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: MarketingAttributionEvent
- Public contract files: 19
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 19
- Interfaces: 4
- DTO/read-model/projection types: 5
- Enums: 0
- Exported repository-shaped contracts: 4
- Contracts referencing domain entities: 0
- `interface IMarketingAttributionEventReadRepository`
- `interface IMarketingAttributionEventRepository`
- `interface IMarketingAttributionEventWriteRepository`
- `interface IMarketingAttributionRangeReadRepository`
- `record CleanupMarketingAttributionCommand`
- `record GetMarketingAttributionRangeQuery`
- `record GetMarketingAttributionSummaryQuery`
- `record MarketingAttributionBreakdownModel`
- `record MarketingAttributionBreakdownRecord`
- `record MarketingAttributionDayModel`
- `record MarketingAttributionDayRecord`
- `record MarketingAttributionEventRecord`
- `record MarketingAttributionRangeFilter`
- `record MarketingAttributionRangeModel`
- `record MarketingAttributionRangeRecord`
- `record MarketingAttributionRecentEventModel`
- `record MarketingAttributionSummaryModel`
- `record MarketingAttributionSummaryRecord`
- `record RecordPremiumConversionCommand`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 17 of 17 matching test files across 6 layers.
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/MarketingAttributionCleanupJobTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/MarketingAttributionIntegrationTests.cs`
- [application] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Application.Tests/MarketingAttributionCoverageTests.cs`
- [domain] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Domain.Tests/MarketingAttributionEventInvariantTests.cs`
- [presentation] `Platform/tests/FoodDiary.Presentation.Api.Tests/MarketingAttributionTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/MarketingIdentitySemanticBoundaryTests.cs`
- [application] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Application.Tests/MarketingAttributionRangeTests.cs`
- [domain] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Domain.Tests/MarketingAttributionSnapshotTests.cs`
- [integration] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Infrastructure.IntegrationTests/Integration/MarketingAttributionEventRepositoryIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/MarketingModuleExtractionTests.cs`
- [application] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Application.Tests/MarketingConsentFailureTests.cs`
- [domain] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Domain.Tests/MarketingConsentSnapshotTests.cs`
- [integration] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Infrastructure.IntegrationTests/MarketingModuleRegistrationTests.cs`
- [application] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Application.Tests/MarketingConversionRecorderTests.cs`
- [domain] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Domain.Tests/MarketingIdConversionTests.cs`
- [application] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Application.Tests/MarketingDependencyInjectionTests.cs`
- [application] `Modules/Marketing/tests/FoodDiary.Modules.Marketing.Application.Tests/MarketingLandingPathTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
