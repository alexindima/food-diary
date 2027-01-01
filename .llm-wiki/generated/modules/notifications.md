---
id: generated.module.notifications
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Notifications

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Notifications/Application/FoodDiary.Modules.Notifications.Application.csproj`
- Business-module dependencies: Users
- Abstraction-contract dependencies: Users
- Business-module consumers: Dietologist, Fasting, Identity, RecipeCommunity, WeeklyCheckIn, WeeklyGoals
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Notifications | `Users.Contracts` | `Modules/Notifications/Application/Commands/ScheduleAdminTestNotification/ScheduleAdminTestNotificationCommandHandler.cs:6` |
| Notifications | `Users.Domain.Contracts` | `Modules/Notifications/Application/Commands/DeliverTestNotification/DeliverTestNotificationCommandHandler.cs:6` |
| Dietologist | `Notifications.Contracts` | `Modules/Dietologist/Application/Commands/AcceptInvitation/AcceptInvitationCommandHandler.cs:11` |
| Fasting | `Notifications.Contracts` | `Modules/Fasting/Application/Commands/SendFastingNotifications/SendFastingNotificationsCommandHandler.cs:4` |
| Identity | `Notifications.Contracts` | `Modules/Identity/Application/Authentication/Commands/GoogleLogin/GoogleLoginCommandHandler.cs:10` |
| RecipeCommunity | `Notifications.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:4` |
| WeeklyCheckIn | `Notifications.Contracts` | `Modules/WeeklyCheckIn/Application/DependencyInjection.cs:11` |
| WeeklyGoals | `Notifications.Contracts` | `Modules/WeeklyGoals/Application/Commands/SendWeeklyGoalReminders/SendWeeklyGoalRemindersCommandHandler.cs:3` |

## Source Areas

- `Modules/Notifications/Application`
- `Modules/Notifications/Application.Abstractions`
- `Modules/Notifications/Domain`
- `Modules/Notifications/Infrastructure`
- `Modules/Notifications/PersistenceModel`
- `Modules/Notifications/Presentation`

## HTTP Surface

### AdminNotificationsController

Source: `Modules/Notifications/Presentation/Controllers/AdminNotificationsController.cs`

- `POST /api/v{version:apiVersion}/admin/users/{id:guid}/notifications/test`

### NotificationOverviewController

Source: `Modules/Notifications/Presentation/Controllers/NotificationOverviewController.cs`

- `GET /api/v{version:apiVersion}/notifications/overview`
- `GET /api/v{version:apiVersion}/notifications/tasks/{taskId:guid}/unread`

### NotificationPushController

Source: `Modules/Notifications/Presentation/Controllers/NotificationPushController.cs`

- `GET /api/v{version:apiVersion}/notifications/push/config`
- `GET /api/v{version:apiVersion}/notifications/push/subscriptions`
- `PUT /api/v{version:apiVersion}/notifications/push/subscription`
- `DELETE /api/v{version:apiVersion}/notifications/push/subscription`

### NotificationsController

Source: `Modules/Notifications/Presentation/Controllers/NotificationsController.cs`

- `GET /api/v{version:apiVersion}/notifications`
- `GET /api/v{version:apiVersion}/notifications/unread-count`
- `POST /api/v{version:apiVersion}/notifications/read-status`
- `PUT /api/v{version:apiVersion}/notifications/{notificationId:guid}/read`
- `PUT /api/v{version:apiVersion}/notifications/read-all`
- `POST /api/v{version:apiVersion}/notifications/test/schedule`
- `GET /api/v{version:apiVersion}/notifications/preferences`
- `PUT /api/v{version:apiVersion}/notifications/preferences`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix
- Declared owned entities: Notification, WebPushSubscription, NotificationWebPushOutboxMessage
- Public contract files: 43
- Observed external consumer groups: 9
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 43
- Interfaces: 26
- DTO/read-model/projection types: 2
- Enums: 0
- Exported repository-shaped contracts: 10
- Contracts referencing domain entities: 5
- `INotificationReadRepository` references `Notification` in `Modules/Notifications/Application.Abstractions/Common/INotificationReadRepository.cs`
- `INotificationWriteRepository` references `Notification` in `Modules/Notifications/Application.Abstractions/Common/INotificationWriteRepository.cs`
- `IWebPushNotificationSender` references `Notification` in `Modules/Notifications/Application.Abstractions/Common/IWebPushNotificationSender.cs`
- `IWebPushSubscriptionReadRepository` references `WebPushSubscription` in `Modules/Notifications/Application.Abstractions/Common/IWebPushSubscriptionReadRepository.cs`
- `IWebPushSubscriptionWriteRepository` references `WebPushSubscription` in `Modules/Notifications/Application.Abstractions/Common/IWebPushSubscriptionWriteRepository.cs`
- `class NotificationCategories`
- `class NotificationErrors`
- `class NotificationTargetUrlResolver`
- `class WebPushDeliveryLimits`
- `interface INotificationInboxReader`
- `interface INotificationInboxWriter`
- `interface INotificationLookupRepository`
- `interface INotificationPusher`
- `interface INotificationReadModelRepository`
- `interface INotificationReadRepository`
- `interface INotificationReadStatusRepository`
- `interface INotificationRepository`
- `interface INotificationTestScheduler`
- `interface INotificationTextRenderer`
- `interface INotificationWebPushOutbox`
- `interface INotificationWebPushOutboxProcessor`
- `interface INotificationWriteRepository`
- `interface IPersonalReminderHistory`
- `interface IPersonalReminderPushEligibility`
- `interface IPersonalReminderReader`
- `interface ITestNotificationDeliveryDispatcher`
- `interface IWebPushConfigurationProvider`
- `interface IWebPushDeliveryAudienceService`
- `interface IWebPushNotificationSender`
- `interface IWebPushSubscriptionCleanup`
- `interface IWebPushSubscriptionLock`
- `interface IWebPushSubscriptionReadModelRepository`
- `interface IWebPushSubscriptionReadRepository`
- `interface IWebPushSubscriptionRepository`
- `interface IWebPushSubscriptionWriteRepository`
- ... 13 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 42 matching test files across 5 layers.
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/ApplicationDependencyInjectionTests.cs`
- [domain] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Domain.Tests/IdentifierCopyContractTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Persistence/NotificationRepositoryTests.cs`
- [presentation] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Presentation.Tests/AdminNotificationsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/NotificationsModuleExtractionTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/DeliverTestNotificationCommandHandlerTests.cs`
- [domain] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Domain.Tests/NotificationInvariantTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Persistence/NotificationWebPushOutboxTests.cs`
- [presentation] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Presentation.Tests/NotificationHttpMappingsTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationContractTests.cs`
- [domain] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Domain.Tests/NotificationsIdConversionTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Persistence/OutboxReplayStreamTests.cs`
- [presentation] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Presentation.Tests/NotificationPushControllerTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationFactoryTests.cs`
- [domain] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Domain.Tests/WebPushRefreshAtomicityTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Resources/NotificationResourceRendererTests.cs`
- [presentation] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Presentation.Tests/NotificationPusherTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationIntentTests.cs`
- [domain] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Domain.Tests/WebPushRequiredEndpointTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Resources/ResourceContractTests.cs`
- [presentation] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Presentation.Tests/NotificationsControllerTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationReadServiceCoverageTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Services/WebPushClientAdapterTests.cs`
- [presentation] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Presentation.Tests/NotificationsPresentationCompositionTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationWriterDeliveryEligibilityTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Services/WebPushEndpointSecurityTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationWriterTests.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Services/WebPushNotificationSenderLoggingTests.cs`
- [application] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Application.Tests/NotificationsFeatureTests.MappingAndCleanup.cs`
- [infrastructure] `Modules/Notifications/tests/FoodDiary.Modules.Notifications.Infrastructure.Tests/Services/WebPushNotificationSenderTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
