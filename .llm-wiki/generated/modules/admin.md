---
id: generated.module.admin
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Admin

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Admin/Application/FoodDiary.Modules.Admin.Application.csproj`
- Business-module dependencies: Ai, Billing, BodyMetrics, ContentReports, DailyAdvices, Gamification, Identity, Lessons, Users
- Abstraction-contract dependencies: Ai, Billing, BodyMetrics, ContentReports, DailyAdvices, Gamification, Identity, Lessons, Users
- Business-module consumers: none observed
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Admin | `Ai.Contracts` | `Modules/Admin/Application/Commands/TestAdminAiPrompt/TestAdminAiPromptCommandHandler.cs:3` |
| Admin | `Billing.Contracts` | `Modules/Admin/Application/Queries/GetAdminMcpAccountSupport/GetAdminMcpAccountSupportQueryHandler.cs:5` |
| Admin | `Billing.Domain.Contracts` | `Modules/Admin/Application/Models/AdminUserPremiumAccessModel.cs:2` |
| Admin | `BodyMetrics.Contracts` | `Modules/Admin/Application/Queries/GetAdminUser/GetAdminUserQueryHandler.cs:12` |
| Admin | `ContentReports.Contracts` | `Modules/Admin/Application/Commands/DismissContentReport/DismissContentReportCommandHandler.cs:3` |
| Admin | `ContentReports.Domain.Contracts` | `Modules/Admin/Application/Commands/DismissContentReport/DismissContentReportCommandHandler.cs:1` |
| Admin | `DailyAdvices.Contracts` | `Modules/Admin/Application/Commands/DeleteAdminDailyAdviceGroup/DeleteAdminDailyAdviceGroupCommandHandler.cs:3` |
| Admin | `Gamification.Contracts` | `Modules/Admin/Application/Commands/CreateAdminAchievementDefinition/CreateAdminAchievementDefinitionCommand.cs:2` |
| Admin | `Gamification.Domain.Contracts` | `Modules/Admin/Application/Commands/CreateAdminAchievementDefinition/CreateAdminAchievementDefinitionCommandValidator.cs:1` |
| Admin | `Identity.Contracts` | `Modules/Admin/Application/Commands/ConfirmAdminMcpQaAccount/ConfirmAdminMcpQaAccountCommandHandler.cs:10` |
| Admin | `Lessons.Contracts` | `Modules/Admin/Application/Commands/CreateAdminLesson/CreateAdminLessonCommandHandler.cs:3` |
| Admin | `Lessons.Domain.Contracts` | `Modules/Admin/Application/Commands/CreateAdminLesson/CreateAdminLessonCommandHandler.cs:1` |
| Admin | `Users.Contracts` | `Modules/Admin/Application/Commands/ConfirmAdminMcpOperation/ConfirmAdminMcpOperationCommandHandler.cs:11` |
| Admin | `Users.Domain.Contracts` | `Modules/Admin/Application/Commands/ConfirmAdminMcpOperation/ConfirmAdminMcpOperationCommandHandler.cs:17` |

## Source Areas

- `Modules/Admin/Application`
- `Modules/Admin/Application.Abstractions`
- `Modules/Admin/Contracts`
- `Modules/Admin/Domain`
- `Modules/Admin/Infrastructure`
- `Modules/Admin/Infrastructure/Integrations/MailInbox`
- `Modules/Admin/PersistenceModel`
- `Modules/Admin/Presentation`

## HTTP Surface

### AdminAchievementDefinitionsController

Source: `Modules/Admin/Presentation/Controllers/AdminAchievementDefinitionsController.cs`

- `GET /api/v{version:apiVersion}/admin/achievement-definitions`
- `POST /api/v{version:apiVersion}/admin/achievement-definitions`
- `PUT /api/v{version:apiVersion}/admin/achievement-definitions/{id:guid}`

### AdminAcquisitionController

Source: `Modules/Admin/Presentation/Controllers/AdminAcquisitionController.cs`

- `GET /api/v{version:apiVersion}/admin/acquisition/range`
- `GET /api/v{version:apiVersion}/admin/acquisition/summary`

### AdminAiPromptsController

Source: `Modules/Admin/Presentation/Controllers/AdminAiPromptsController.cs`

- `GET /api/v{version:apiVersion}/admin/ai-prompts/scenarios`
- `POST /api/v{version:apiVersion}/admin/ai-prompts/preview`
- `POST /api/v{version:apiVersion}/admin/ai-prompts/test`
- `GET /api/v{version:apiVersion}/admin/ai-prompts`
- `GET /api/v{version:apiVersion}/admin/ai-prompts/{key:maxlength(64)}/{locale:maxlength(10)}/revisions`
- `PUT /api/v{version:apiVersion}/admin/ai-prompts/{key:maxlength(64)}/{locale:maxlength(10)}`

### AdminAiUsageController

Source: `Modules/Admin/Presentation/Controllers/AdminAiUsageController.cs`

- `GET /api/v{version:apiVersion}/admin/ai-usage/summary`

### AdminAuditController

Source: `Modules/Admin/Presentation/Controllers/AdminAuditController.cs`

- `GET /api/v{version:apiVersion}/admin/audit`

### AdminBillingController

Source: `Modules/Admin/Presentation/Controllers/AdminBillingController.cs`

- `GET /api/v{version:apiVersion}/admin/billing/cancellations`
- `GET /api/v{version:apiVersion}/admin/billing/revenue-summary`
- `GET /api/v{version:apiVersion}/admin/billing/subscriptions`
- `GET /api/v{version:apiVersion}/admin/billing/payments`
- `GET /api/v{version:apiVersion}/admin/billing/webhook-events`

### AdminBugReportsController

Source: `Modules/Admin/Presentation/Controllers/AdminBugReportsController.cs`

- `GET /api/v{version:apiVersion}/admin/bugs`
- `GET /api/v{version:apiVersion}/admin/bugs/journal`

### AdminCollaborationAuditController

Source: `Modules/Admin/Presentation/Controllers/AdminCollaborationAuditController.cs`

- `GET /api/v{version:apiVersion}/admin/users/collaboration-audit`

### AdminDailyAdvicesController

Source: `Modules/Admin/Presentation/Controllers/AdminDailyAdvicesController.cs`

- `GET /api/v{version:apiVersion}/admin/daily-advices`
- `POST /api/v{version:apiVersion}/admin/daily-advices/import`
- `GET /api/v{version:apiVersion}/admin/daily-advices/groups`
- `POST /api/v{version:apiVersion}/admin/daily-advices/groups/import`
- `PUT /api/v{version:apiVersion}/admin/daily-advices/groups/{id:guid}`
- `DELETE /api/v{version:apiVersion}/admin/daily-advices/groups/{id:guid}`

### AdminDashboardController

Source: `Modules/Admin/Presentation/Controllers/AdminDashboardController.cs`

- `GET /api/v{version:apiVersion}/admin/dashboard/overview`
- `GET /api/v{version:apiVersion}/admin/dashboard`

### AdminEmailTemplatesController

Source: `Modules/Admin/Presentation/Controllers/AdminEmailTemplatesController.cs`

- `GET /api/v{version:apiVersion}/admin/email-templates`
- `GET /api/v{version:apiVersion}/admin/email-templates/{key:maxlength(64)}/{locale:maxlength(10)}/revisions`
- `PUT /api/v{version:apiVersion}/admin/email-templates/{key:maxlength(64)}/{locale:maxlength(10)}`
- `POST /api/v{version:apiVersion}/admin/email-templates/test`

### AdminFeaturesController

Source: `Modules/Admin/Presentation/Controllers/AdminFeaturesController.cs`

- `GET /api/v{version:apiVersion}/admin/features`
- `PUT /api/v{version:apiVersion}/admin/features/{key}`
- `GET /api/v{version:apiVersion}/admin/users/{id:guid}/tester`
- `PUT /api/v{version:apiVersion}/admin/users/{id:guid}/tester`

### AdminLessonsController

Source: `Modules/Admin/Presentation/Controllers/AdminLessonsController.cs`

- `GET /api/v{version:apiVersion}/admin/lessons`
- `POST /api/v{version:apiVersion}/admin/lessons`
- `POST /api/v{version:apiVersion}/admin/lessons/import`
- `PUT /api/v{version:apiVersion}/admin/lessons/{id:guid}`
- `DELETE /api/v{version:apiVersion}/admin/lessons/{id:guid}`

### AdminMailInboxController

Source: `Modules/Admin/Presentation/Controllers/AdminMailInboxController.cs`

- `GET /api/v{version:apiVersion}/admin/mail-inbox/messages/unread-summary`
- `GET /api/v{version:apiVersion}/admin/mail-inbox/messages/page`
- `GET /api/v{version:apiVersion}/admin/mail-inbox/messages`
- `GET /api/v{version:apiVersion}/admin/mail-inbox/messages/{id:guid}`
- `POST /api/v{version:apiVersion}/admin/mail-inbox/messages/{id:guid}/read`
- `POST /api/v{version:apiVersion}/admin/mail-inbox/messages/{id:guid}/reply`

### AdminModerationController

Source: `Modules/Admin/Presentation/Controllers/AdminModerationController.cs`

- `GET /api/v{version:apiVersion}/admin/moderation`
- `POST /api/v{version:apiVersion}/admin/moderation/{id:guid}/review`
- `POST /api/v{version:apiVersion}/admin/moderation/{id:guid}/dismiss`

### AdminOutgoingEmailsController

Source: `Modules/Admin/Presentation/Controllers/AdminOutgoingEmailsController.cs`

- `GET /api/v{version:apiVersion}/admin/outgoing-emails`

### AdminRecipeModerationController

Source: `Modules/Admin/Presentation/Controllers/AdminRecipeModerationController.cs`

- `GET /api/v{version:apiVersion}/admin/moderation/recipes`
- `GET /api/v{version:apiVersion}/admin/moderation/recipes/{id:guid}`
- `GET /api/v{version:apiVersion}/admin/moderation/recipes/{id:guid}/images/{assetId:guid}`
- `POST /api/v{version:apiVersion}/admin/moderation/recipes/{id:guid}/resolve`
- `POST /api/v{version:apiVersion}/admin/moderation/recipes/{id:guid}/retry`
- `GET /api/v{version:apiVersion}/admin/moderation/rules`
- `PUT /api/v{version:apiVersion}/admin/moderation/rules`
- `POST /api/v{version:apiVersion}/admin/moderation/rules/{id:guid}/restore`

### AdminRetentionController

Source: `Modules/Admin/Presentation/Controllers/AdminRetentionController.cs`

- `GET /api/v{version:apiVersion}/admin/analytics/retention`

### AdminTelemetryController

Source: `Modules/Admin/Presentation/Controllers/AdminTelemetryController.cs`

- `GET /api/v{version:apiVersion}/admin/telemetry/fasting`

### AdminUserCreationController

Source: `Modules/Admin/Presentation/Controllers/AdminUserCreationController.cs`

- `POST /api/v{version:apiVersion}/admin/users`

### AdminUserDiaryFeedbackController

Source: `Modules/Admin/Presentation/Controllers/AdminUserDiaryFeedbackController.cs`

- `GET /api/v{version:apiVersion}/admin/users/{id:guid}/diary-feedback`
- `POST /api/v{version:apiVersion}/admin/users/{id:guid}/diary-feedback`

### AdminUserPasswordController

Source: `Modules/Admin/Presentation/Controllers/AdminUserPasswordController.cs`

- `PATCH /api/v{version:apiVersion}/admin/users/{id:guid}/password`

### AdminUserPremiumGrantController

Source: `Modules/Admin/Presentation/Controllers/AdminUserPremiumGrantController.cs`

- `GET /api/v{version:apiVersion}/admin/users/{id:guid}/premium-grant`
- `PUT /api/v{version:apiVersion}/admin/users/{id:guid}/premium-grant`
- `DELETE /api/v{version:apiVersion}/admin/users/{id:guid}/premium-grant`

### AdminUsersController

Source: `Modules/Admin/Presentation/Controllers/AdminUsersController.cs`

- `GET /api/v{version:apiVersion}/admin/users`
- `GET /api/v{version:apiVersion}/admin/users/{id:guid}`
- `GET /api/v{version:apiVersion}/admin/users/{id:guid}/role-audit`
- `GET /api/v{version:apiVersion}/admin/users/impersonation-sessions`
- `GET /api/v{version:apiVersion}/admin/users/login-events`
- `GET /api/v{version:apiVersion}/admin/users/login-summary`
- `PATCH /api/v{version:apiVersion}/admin/users/{id:guid}`
- `POST /api/v{version:apiVersion}/admin/users/{id:guid}/impersonation`

### FeaturesController

Source: `Modules/Admin/Presentation/Controllers/FeaturesController.cs`

- `GET /api/v{version:apiVersion}/features`

## Boundary Health

- Role: orchestrator
- Physical isolation: module-root
- Architecture guardrails: assembly-isolated
- Declared owned entities: AdminImpersonationSession
- Public contract files: 97
- Observed external consumer groups: 3
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 97
- Interfaces: 20
- DTO/read-model/projection types: 28
- Enums: 3
- Exported repository-shaped contracts: 5
- Contracts referencing domain entities: 3
- `IAdminImpersonationSessionWriteRepository` references `AdminImpersonationSession` in `Modules/Admin/Application.Abstractions/Common/IAdminImpersonationSessionWriteRepository.cs`
- `IAdminMcpOperationRepository` references `AdminMcpOperation` in `Modules/Admin/Application.Abstractions/Common/IAdminMcpOperationRepository.cs`
- `IAdminMcpQaAccountRepository` references `AdminMcpQaAccount` in `Modules/Admin/Application.Abstractions/Common/IAdminMcpQaAccountRepository.cs`
- `class AdminMailInboxErrors`
- `class AdminMcpOperationErrors`
- `class AdminMcpQaAccountErrors`
- `class FeatureErrors`
- `class ImpersonationErrors`
- `enum AdminDashboardSmokeOutcome`
- `enum AdminMcpOperationKind`
- `enum AdminMcpOperationStatus`
- `interface IAdminBillingQuery`
- `interface IAdminBillingRepository`
- `interface IAdminBugReportReader`
- `interface IAdminDashboardMetricsReader`
- `interface IAdminImpersonationHandoffService`
- `interface IAdminImpersonationSessionQuery`
- `interface IAdminImpersonationSessionWriteRepository`
- `interface IAdminMailInboxReader`
- `interface IAdminMcpOperationRepository`
- `interface IAdminMcpQaAccountRepository`
- `interface IAdminRetentionReader`
- `interface IAdminUserDiaryActivityReader`
- `interface IAdminUserPremiumAccessReader`
- `interface IAdminUserRoleAuditQuery`
- `interface IAdminUserRoleAuditRepository`
- `interface IBugAcknowledgementReceipts`
- `interface IBugAcknowledgementSource`
- `interface IDiaryFeedbackReceipts`
- `interface IFeatureRolloutReader`
- `interface IFeatureRolloutWriter`
- `record AdminAuditRunSummary`
- `record AdminBillingCancellationReadModel`
- ... 67 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 79 matching test files across 7 layers.
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/AdminMcpDraftCleanupJobTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/AdminAiPromptRevisionIntegrationTests.cs`
- [application] `Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/AdminAchievementDefinitionHandlerTests.cs`
- [domain] `Modules/Admin/tests/FoodDiary.Modules.Admin.Domain.Tests/Domain/AdminInvariantTests.cs`
- [infrastructure] `Modules/Admin/tests/FoodDiary.Modules.Admin.Infrastructure.Tests/AdminPersistenceRegistrationTests.cs`
- [presentation] `Modules/Admin/tests/FoodDiary.Modules.Admin.Presentation.Tests/AdminAchievementDefinitionsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AdminModuleExtractionTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/AdminAiPromptWorkbenchIntegrationTests.cs`
- [other] `Hosts/tests/FoodDiary.Web.Api.Tests/Extensions/AdminMcpOAuthRegistrationTests.cs`
- [application] `Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/AdminDashboardOverviewTests.cs`
- [infrastructure] `Modules/Admin/tests/FoodDiary.Modules.Admin.Infrastructure.Tests/Authentication/AdminImpersonationHandoffServiceTests.cs`
- [presentation] `Modules/Admin/tests/FoodDiary.Modules.Admin.Presentation.Tests/AdminAiPromptTestControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AdminNamespaceTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/AdminDiaryFeedbackApiTests.cs`
- [other] `Hosts/tests/FoodDiary.Web.Api.Tests/Extensions/AdminProxyOriginTests.cs`
- [application] `Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/AdminDashboardSmokeTests.cs`
- [infrastructure] `Modules/Admin/tests/FoodDiary.Modules.Admin.Infrastructure.Tests/Integrations/AdminBugReportReaderTests.cs`
- [presentation] `Modules/Admin/tests/FoodDiary.Modules.Admin.Presentation.Tests/AdminBillingCancellationControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/AdminScalarBoundaryTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/AdminMailTransportTests.cs`
- [other] `Hosts/tests/FoodDiary.Web.Api.Tests/Options/AdminDashboardSmokeOptionsTests.cs`
- [application] `Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/AdminFeatureTests.DefaultMailReaderTests.cs`
- [infrastructure] `Modules/Admin/tests/FoodDiary.Modules.Admin.Infrastructure.Tests/Integrations/AdminMailInboxRegistrationTests.cs`
- [presentation] `Modules/Admin/tests/FoodDiary.Modules.Admin.Presentation.Tests/AdminControllersCoverageTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/AdminMcpConfirmationTransportTests.cs`
- [other] `Hosts/tests/FoodDiary.Web.Api.Tests/Options/AdminMcpOptionsTests.cs`
- [application] `Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/Admin/AdminFeatureTests.LessonCommandTests.cs`
- [infrastructure] `Modules/Admin/tests/FoodDiary.Modules.Admin.Infrastructure.Tests/Integrations/BugAcknowledgementPagingTests.cs`
- [presentation] `Modules/Admin/tests/FoodDiary.Modules.Admin.Presentation.Tests/AdminDashboardOverviewTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/AdminMcpStandaloneOAuthTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
