---
id: generated.module.fasting
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Fasting

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Fasting/Application/FoodDiary.Modules.Fasting.Application.csproj`
- Business-module dependencies: Notifications, Users
- Abstraction-contract dependencies: Notifications, Users
- Business-module consumers: Dashboard
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Fasting | `Notifications.Contracts` | `Modules/Fasting/Application/Commands/SendFastingNotifications/SendFastingNotificationsCommandHandler.cs:4` |
| Fasting | `Users.Contracts` | `Modules/Fasting/Application/Commands/EndFasting/EndFastingCommandHandler.cs:7` |
| Fasting | `Users.Domain.Contracts` | `Modules/Fasting/Application/Commands/EndFasting/EndFastingCommandHandler.cs:8` |
| Dashboard | `Fasting.Contracts` | `Modules/Dashboard/Application/Services/DashboardSectionDataLoader.cs:3` |

## Source Areas

- `Modules/Fasting/Application`
- `Modules/Fasting/Application.Abstractions`
- `Modules/Fasting/Contracts`
- `Modules/Fasting/Domain`
- `Modules/Fasting/Infrastructure`
- `Modules/Fasting/PersistenceModel`
- `Modules/Fasting/Presentation`

## HTTP Surface

### FastingController

Source: `Modules/Fasting/Presentation/Controllers/FastingController.cs`

- `POST /api/v{version:apiVersion}/fasting/start`
- `PUT /api/v{version:apiVersion}/fasting/end`
- `PUT /api/v{version:apiVersion}/fasting/current/duration`
- `PUT /api/v{version:apiVersion}/fasting/current/duration/reduce`
- `PUT /api/v{version:apiVersion}/fasting/current/check-in`
- `PUT /api/v{version:apiVersion}/fasting/current/skip-day`
- `PUT /api/v{version:apiVersion}/fasting/current/postpone-day`

### FastingInsightsController

Source: `Modules/Fasting/Presentation/Controllers/FastingInsightsController.cs`

- `GET /api/v{version:apiVersion}/fasting/stats`
- `GET /api/v{version:apiVersion}/fasting/insights`

### FastingReadController

Source: `Modules/Fasting/Presentation/Controllers/FastingReadController.cs`

- `GET /api/v{version:apiVersion}/fasting/current`
- `GET /api/v{version:apiVersion}/fasting/overview`
- `GET /api/v{version:apiVersion}/fasting/history`

### LogsController

Source: `Modules/Fasting/Presentation/Features/Logs/LogsController.cs`

- `POST /api/v{version:apiVersion}/logs`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: FastingPlan, FastingOccurrence, FastingCheckIn, FastingSession, FastingTelemetryEvent
- Public contract files: 37
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 37
- Interfaces: 17
- DTO/read-model/projection types: 12
- Enums: 0
- Exported repository-shaped contracts: 17
- Contracts referencing domain entities: 9
- `IFastingCheckInReadRepository` references `FastingCheckIn` in `Modules/Fasting/Application.Abstractions/Common/IFastingCheckInReadRepository.cs`
- `IFastingCheckInWriteRepository` references `FastingCheckIn` in `Modules/Fasting/Application.Abstractions/Common/IFastingCheckInWriteRepository.cs`
- `IFastingOccurrenceReadRepository` references `FastingOccurrence` in `Modules/Fasting/Application.Abstractions/Common/IFastingOccurrenceReadRepository.cs`
- `IFastingOccurrenceWriteRepository` references `FastingOccurrence` in `Modules/Fasting/Application.Abstractions/Common/IFastingOccurrenceWriteRepository.cs`
- `IFastingPlanReadRepository` references `FastingPlan` in `Modules/Fasting/Application.Abstractions/Common/IFastingPlanReadRepository.cs`
- `IFastingPlanWriteRepository` references `FastingPlan` in `Modules/Fasting/Application.Abstractions/Common/IFastingPlanWriteRepository.cs`
- `IFastingSessionReadRepository` references `FastingSession` in `Modules/Fasting/Application.Abstractions/Common/IFastingSessionReadRepository.cs`
- `IFastingSessionWriteRepository` references `FastingSession` in `Modules/Fasting/Application.Abstractions/Common/IFastingSessionWriteRepository.cs`
- `FastingActiveOccurrenceModel` references `FastingOccurrence` in `Modules/Fasting/Application.Abstractions/Models/FastingActiveOccurrenceModel.cs`
- `class FastingErrors`
- `interface IFastingCheckInReadModelRepository`
- `interface IFastingCheckInReadRepository`
- `interface IFastingCheckInRepository`
- `interface IFastingCheckInWriteRepository`
- `interface IFastingOccurrenceReadModelRepository`
- `interface IFastingOccurrenceReadRepository`
- `interface IFastingOccurrenceRepository`
- `interface IFastingOccurrenceWriteRepository`
- `interface IFastingPlanReadRepository`
- `interface IFastingPlanRepository`
- `interface IFastingPlanWriteRepository`
- `interface IFastingSessionReadRepository`
- `interface IFastingSessionRepository`
- `interface IFastingSessionWriteRepository`
- `interface IFastingTelemetryEventReadRepository`
- `interface IFastingTelemetryEventRepository`
- `interface IFastingTelemetryEventWriteRepository`
- `record CleanupFastingTelemetryCommand`
- `record FastingActiveOccurrenceModel`
- `record FastingCheckInModel`
- `record FastingCheckInReadModel`
- `record FastingInsightsModel`
- `record FastingMessageModel`
- `record FastingOccurrenceReadModel`
- `record FastingOverviewModel`
- `record FastingPlanReadModel`
- `record FastingSessionModel`
- `record FastingStatsModel`
- `record FastingTelemetryEventRecord`
- ... 7 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 42 matching test files across 7 layers.
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/FastingNotificationJobTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FastingApiIntegrationTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingErrorContractTests.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingCheckInChronologyTests.cs`
- [infrastructure] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Infrastructure.Tests/FastingOccurrenceConcurrencyTests.cs`
- [presentation] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Presentation.Tests/ClientErrorDiagnosticsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/FastingModuleExtractionTests.cs`
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/FastingTelemetryCleanupJobTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FastingNotificationConcurrencyTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingFeatureTests.Adjustments.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingCheckInInvariantTests.cs`
- [infrastructure] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [presentation] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Presentation.Tests/ClientTelemetryLogHttpRequestValidationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/FastingReminderSemanticBoundaryTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/FastingNotificationReliabilityIntegrationTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingFeatureTests.Cyclic.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingCompletionChronologyTests.cs`
- [presentation] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Presentation.Tests/ClientTelemetryRouteTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingFeatureTests.End.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingIdContractTests.cs`
- [integration] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Infrastructure.Tests/FastingTelemetryEventRepositoryIntegrationTests.cs`
- [presentation] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Presentation.Tests/FastingHttpMappingsTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingFeatureTests.EndBoundaries.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingOccurrenceInvariantTests.cs`
- [presentation] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Presentation.Tests/FastingReadControllerTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingFeatureTests.Mappings.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingPlanInvariantTests.cs`
- [presentation] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Presentation.Tests/FastingTelemetrySummaryServiceTests.cs`
- [application] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Application.Tests/FastingFeatureTests.Notifications.cs`
- [domain] `Modules/Fasting/tests/FoodDiary.Modules.Fasting.Domain.Tests/FastingSessionInvariantTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
