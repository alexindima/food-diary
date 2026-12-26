---
id: generated.module.cycles
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Cycles

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Cycles/Application/FoodDiary.Modules.Cycles.Application.csproj`
- Business-module dependencies: Meals, Users
- Abstraction-contract dependencies: Meals, Users
- Business-module consumers: Dashboard, Export
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Cycles | `Meals.Contracts` | `Modules/Cycles/Application/Queries/GetCycleNutritionSummary/CycleNutritionSummaryCalculator.cs:1` |
| Cycles | `Users.Contracts` | `Modules/Cycles/Application/Commands/ClearCycleDay/ClearCycleDayCommandHandler.cs:1` |
| Cycles | `Users.Domain.Contracts` | `Modules/Cycles/Application/Commands/ClearCycleDay/ClearCycleDayCommandHandler.cs:10` |
| Dashboard | `Cycles.Contracts` | `Modules/Dashboard/Application/Services/DashboardCycleProjection.cs:1` |
| Export | `Cycles.Contracts` | `Modules/Export/Application/Queries/ExportCycle/ExportCycleQueryHandler.cs:2` |
| Export | `Cycles.Domain.Contracts` | `Modules/Export/Application/Services/CycleCsvGenerator.cs:4` |

## Source Areas

- `Modules/Cycles/Application`
- `Modules/Cycles/Application.Abstractions`
- `Modules/Cycles/Contracts`
- `Modules/Cycles/Presentation`

## HTTP Surface

### CycleLogsController

Source: `Modules/Cycles/Presentation/Controllers/CycleLogsController.cs`

- `PUT /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/days`
- `DELETE /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/days`
- `PUT /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/factors`

### CyclesController

Source: `Modules/Cycles/Presentation/Controllers/CyclesController.cs`

- `GET /api/v{version:apiVersion}/cycles/current`
- `GET /api/v{version:apiVersion}/cycles/privacy`
- `GET /api/v{version:apiVersion}/cycles/current/nutrition-summary`
- `POST /api/v{version:apiVersion}/cycles`
- `DELETE /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}`
- `PUT /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/settings`
- `PUT /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/consents/{purpose:int}`

### MenstrualEpisodesController

Source: `Modules/Cycles/Presentation/Controllers/MenstrualEpisodesController.cs`

- `PUT /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/period-start`
- `PUT /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/menstrual-episodes/{menstrualEpisodeId:guid}`
- `DELETE /api/v{version:apiVersion}/cycles/{cycleProfileId:guid}/menstrual-episodes/{menstrualEpisodeId:guid}`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: CycleProfile, CycleFactor, CycleConsent, CycleSymptomEntry, CyclePredictionRevision, BleedingEntry, FertilitySignal
- Public contract files: 26
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 26
- Interfaces: 2
- DTO/read-model/projection types: 22
- Enums: 0
- Exported repository-shaped contracts: 2
- Contracts referencing domain entities: 1
- `ICycleWriteRepository` references `CycleProfile` in `Modules/Cycles/Application.Abstractions/Common/ICycleWriteRepository.cs`
- `class CycleErrors`
- `interface ICycleReadModelRepository`
- `interface ICycleWriteRepository`
- `record BleedingEntryModel`
- `record BleedingEntryReadModel`
- `record CycleConsentModel`
- `record CycleConsentReadModel`
- `record CycleDayNoteModel`
- `record CycleDayNoteReadModel`
- `record CycleFactorModel`
- `record CycleFactorReadModel`
- `record CycleLogDayModel`
- `record CycleModel`
- `record CycleNutritionSummaryModel`
- `record CyclePredictionRevisionModel`
- `record CyclePredictionRevisionReadModel`
- `record CyclePredictionsModel`
- `record CyclePrivacyReadModel`
- `record CycleProfileReadModel`
- `record CycleSymptomEntryModel`
- `record CycleSymptomEntryReadModel`
- `record FertilitySignalModel`
- `record FertilitySignalReadModel`
- `record GetCurrentCycleQuery`
- `record MenstrualEpisodeModel`
- `record MenstrualEpisodeReadModel`

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 37 matching test files across 6 layers.
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.ConsentAndConfirmation.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleAdditionalInvariantTests.cs`
- [integration] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Infrastructure.IntegrationTests/CycleRepositoryIntegrationTests.cs`
- [infrastructure] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Infrastructure.Tests/CyclesModuleRegistrationTests.cs`
- [presentation] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Presentation.Tests/CycleHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/CyclesModuleExtractionTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.CreateAndRead.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleDayNoteTests.cs`
- [presentation] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Presentation.Tests/CyclesControllerCoverageTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/CyclesContextCompositionIntegrationTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.DayCommands.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleEnumContractTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.DayNotes.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleFactorEditingTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.DeleteProfile.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleIdConversionTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.EpisodeCommands.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleInternalOperationsTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.EpisodeValidation.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleProfileInvariantTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.Estimates.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/CycleSettingsAtomicityTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.FactorCommands.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/FertilitySignalTextTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.FactorEditing.cs`
- [domain] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Domain.Tests/PredictionValueTests.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.MappingAndPrediction.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.NutritionCalendar.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.NutritionSummary.cs`
- [application] `Modules/Cycles/tests/FoodDiary.Modules.Cycles.Application.Tests/CyclesFeatureTests.Privacy.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
