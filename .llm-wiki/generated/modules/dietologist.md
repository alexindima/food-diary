---
id: generated.module.dietologist
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Dietologist

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Dietologist/Application/FoodDiary.Modules.Dietologist.Application.csproj`
- Business-module dependencies: EmailTemplates, Notifications, Users
- Abstraction-contract dependencies: EmailTemplates, Meals, Notifications, Users
- Business-module consumers: Dashboard
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Dietologist | `EmailTemplates.Contracts` | `Modules/Dietologist/Application/Services/DietologistEmailSender.cs:2` |
| Dietologist | `Meals.Domain.Contracts` | `Modules/Dietologist/Application/Commands/ChangeClientTaskStatus/ChangeClientTaskStatusCommandHandler.cs:7` |
| Dietologist | `Notifications.Contracts` | `Modules/Dietologist/Application/Commands/AcceptInvitation/AcceptInvitationCommandHandler.cs:11` |
| Dietologist | `Users.Contracts` | `Modules/Dietologist/Application/Commands/AcceptInvitation/AcceptInvitationCommandHandler.cs:7` |
| Dietologist | `Users.Domain.Contracts` | `Modules/Dietologist/Application/AttentionSignals/AttentionSignalAudit.cs:6` |
| Dashboard | `Dietologist.Contracts` | `Modules/Dashboard/Application/Queries/GetDietologistClientDashboard/DietologistDashboardProjection.cs:2` |

## Source Areas

- `Modules/Dietologist/Application`
- `Modules/Dietologist/Application.Abstractions`
- `Modules/Dietologist/Domain`
- `Modules/Dietologist/Infrastructure`
- `Modules/Dietologist/PersistenceModel`
- `Modules/Dietologist/Presentation`

## HTTP Surface

### BulkRecommendationsController

Source: `Modules/Dietologist/Presentation/Controllers/BulkRecommendationsController.cs`

- `POST /api/v{version:apiVersion}/dietologist/recommendations/bulk`

### ClientTasksController

Source: `Modules/Dietologist/Presentation/Controllers/ClientTasksController.cs`

- `GET /api/v{version:apiVersion}/client-tasks`
- `GET /api/v{version:apiVersion}/client-tasks/plan`
- `PUT /api/v{version:apiVersion}/client-tasks/{taskId:guid}/status`

### DietologistAttentionController

Source: `Modules/Dietologist/Presentation/Controllers/DietologistAttentionController.cs`

- `GET /api/v{version:apiVersion}/dietologist/clients/attention`
- `PUT /api/v{version:apiVersion}/dietologist/clients/attention/{signalId}/state`

### DietologistClientTasksController

Source: `Modules/Dietologist/Presentation/Controllers/DietologistClientTasksController.cs`

- `GET /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}/tasks`
- `POST /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}/tasks`
- `PUT /api/v{version:apiVersion}/dietologist/clients/tasks/{taskId:guid}/cancel`

### DietologistClientsController

Source: `Modules/Dietologist/Presentation/Controllers/DietologistClientsController.cs`

- `GET /api/v{version:apiVersion}/dietologist/clients`
- `GET /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}`
- `DELETE /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}`
- `GET /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}/dashboard`
- `GET /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}/goals`
- `POST /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}/recommendations`
- `GET /api/v{version:apiVersion}/dietologist/clients/{clientUserId:guid}/recommendations`

### DietologistController

Source: `Modules/Dietologist/Presentation/Controllers/DietologistController.cs`

- `POST /api/v{version:apiVersion}/dietologist/invite`
- `DELETE /api/v{version:apiVersion}/dietologist/relationship`
- `PUT /api/v{version:apiVersion}/dietologist/permissions`
- `GET /api/v{version:apiVersion}/dietologist/my-dietologist`
- `GET /api/v{version:apiVersion}/dietologist/relationship`

### DietologistInvitationsController

Source: `Modules/Dietologist/Presentation/Controllers/DietologistInvitationsController.cs`

- `POST /api/v{version:apiVersion}/dietologist/accept`
- `POST /api/v{version:apiVersion}/dietologist/decline`
- `GET /api/v{version:apiVersion}/dietologist/invitations/{invitationId:guid}/current-user`
- `POST /api/v{version:apiVersion}/dietologist/invitations/{invitationId:guid}/accept-current-user`
- `POST /api/v{version:apiVersion}/dietologist/invitations/{invitationId:guid}/decline-current-user`
- `GET /api/v{version:apiVersion}/dietologist/invitation/{invitationId:guid}`

### RecommendationTemplatesController

Source: `Modules/Dietologist/Presentation/Controllers/RecommendationTemplatesController.cs`

- `GET /api/v{version:apiVersion}/dietologist/recommendation-templates`
- `POST /api/v{version:apiVersion}/dietologist/recommendation-templates`
- `PUT /api/v{version:apiVersion}/dietologist/recommendation-templates/{templateId:guid}`
- `DELETE /api/v{version:apiVersion}/dietologist/recommendation-templates/{templateId:guid}`

### RecommendationsController

Source: `Modules/Dietologist/Presentation/Controllers/RecommendationsController.cs`

- `GET /api/v{version:apiVersion}/recommendations`
- `PUT /api/v{version:apiVersion}/recommendations/{recommendationId:guid}/read`
- `GET /api/v{version:apiVersion}/recommendations/{recommendationId:guid}/comments`
- `POST /api/v{version:apiVersion}/recommendations/{recommendationId:guid}/comments`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: project
- Architecture guardrails: project-reference-matrix
- Declared owned entities: ClientTask, DietologistInvitation, Recommendation, RecommendationBulkDispatch, RecommendationComment, RecommendationTemplate
- Public contract files: 41
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 41
- Interfaces: 23
- DTO/read-model/projection types: 14
- Enums: 0
- Exported repository-shaped contracts: 19
- Contracts referencing domain entities: 10
- `IClientTaskReminderRepository` references `ClientTask` in `Modules/Dietologist/Application.Abstractions/Common/IClientTaskReminderRepository.cs`
- `IClientTaskWriteRepository` references `ClientTask` in `Modules/Dietologist/Application.Abstractions/Common/IClientTaskWriteRepository.cs`
- `IDietologistInvitationCreationRepository` references `DietologistInvitation` in `Modules/Dietologist/Application.Abstractions/Common/IDietologistInvitationCreationRepository.cs`
- `IDietologistInvitationReadRepository` references `DietologistInvitation` in `Modules/Dietologist/Application.Abstractions/Common/IDietologistInvitationReadRepository.cs`
- `IDietologistInvitationWriteRepository` references `DietologistInvitation` in `Modules/Dietologist/Application.Abstractions/Common/IDietologistInvitationWriteRepository.cs`
- `IRecommendationBulkDispatchWriteRepository` references `RecommendationBulkDispatch` in `Modules/Dietologist/Application.Abstractions/Common/IRecommendationBulkDispatchWriteRepository.cs`
- `IRecommendationCommentWriteRepository` references `RecommendationComment` in `Modules/Dietologist/Application.Abstractions/Common/IRecommendationCommentWriteRepository.cs`
- `IRecommendationReadRepository` references `Recommendation` in `Modules/Dietologist/Application.Abstractions/Common/IRecommendationReadRepository.cs`
- `IRecommendationTemplateWriteRepository` references `RecommendationTemplate` in `Modules/Dietologist/Application.Abstractions/Common/IRecommendationTemplateWriteRepository.cs`
- `IRecommendationWriteRepository` references `Recommendation` in `Modules/Dietologist/Application.Abstractions/Common/IRecommendationWriteRepository.cs`
- `class DietologistErrors`
- `interface IAttentionSignalMetricsReadService`
- `interface IClientTaskMealReader`
- `interface IClientTaskReadModelRepository`
- `interface IClientTaskReminderRepository`
- `interface IClientTaskRepository`
- `interface IClientTaskWriteRepository`
- `interface IDietologistDeliveryReader`
- `interface IDietologistEmailSender`
- `interface IDietologistInvitationCreationRepository`
- `interface IDietologistInvitationReadModelRepository`
- `interface IDietologistInvitationReadRepository`
- `interface IDietologistInvitationWriteRepository`
- `interface IRecommendationBulkDispatchLookupRepository`
- `interface IRecommendationBulkDispatchRepository`
- `interface IRecommendationBulkDispatchWriteRepository`
- `interface IRecommendationCommentReadModelRepository`
- `interface IRecommendationCommentWriteRepository`
- `interface IRecommendationReadModelRepository`
- `interface IRecommendationReadRepository`
- `interface IRecommendationTemplateReadModelRepository`
- `interface IRecommendationTemplateRepository`
- `interface IRecommendationTemplateWriteRepository`
- `interface IRecommendationWriteRepository`
- `record AttentionSignalDailyCaloriesReadModel`
- `record AttentionSignalMetricsReadModel`
- `record AttentionSignalScope`
- `record AttentionSignalWeightPointReadModel`
- `record ClientOverviewReadModel`
- `record ClientTaskFilter`
- ... 11 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 68 matching test files across 6 layers.
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DietologistInvitationCurrentUserFlowTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/AttentionSignalTests.cs`
- [domain] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Domain.Tests/ClientTaskIdTests.cs`
- [infrastructure] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Infrastructure.Tests/ModuleRegistrationTests.cs`
- [presentation] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Presentation.Tests/DietologistClientsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/DietologistAuditOwnershipTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/DietologistInvitationNotificationIntegrationTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/Authentication/SecretInputLimitValidatorTests.cs`
- [domain] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Domain.Tests/ClientTaskInvariantTests.cs`
- [infrastructure] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Infrastructure.Tests/Persistence/CollaborationAuditInterceptorTests.cs`
- [presentation] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Presentation.Tests/DietologistControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/DietologistDeliveryBoundaryTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/BulkCreateRecommendationsHandlerTests.cs`
- [domain] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Domain.Tests/ClientTaskTimestampTests.cs`
- [infrastructure] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Infrastructure.Tests/Persistence/CollaborationAuditRegistrationTests.cs`
- [presentation] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Presentation.Tests/DietologistHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/DietologistPagedInvitationReadIntegrationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/DietologistModuleBoundaryTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/BulkRecommendationResultTests.cs`
- [domain] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Domain.Tests/CollaborationDomainEventTests.cs`
- [infrastructure] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Infrastructure.Tests/Services/DietologistEmailSenderTests.cs`
- [presentation] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Presentation.Tests/DietologistInvitationsControllerTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/DietologistPersistenceIntegrationTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/ClientTaskDueReminderProcessorTests.cs`
- [domain] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Domain.Tests/DietologistIdContractTests.cs`
- [presentation] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Presentation.Tests/DietologistNewEndpointsCoverageTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/DietologistRelationshipLifecycleIntegrationTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/ClientTaskHandlerTests.cs`
- [domain] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Domain.Tests/DietologistInvitationInputTests.cs`
- [application] `Modules/Dietologist/tests/FoodDiary.Modules.Dietologist.Application.Tests/DefaultClientTaskPaginationTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
