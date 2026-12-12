---
id: generated.module.billing
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Billing

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Billing/Application/FoodDiary.Modules.Billing.Application.csproj`
- Business-module dependencies: Identity, Marketing, Users
- Abstraction-contract dependencies: Identity, Marketing, Users
- Business-module consumers: Admin
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Billing | `Identity.Contracts` | `Modules/Billing/Application/Commands/SendCancellationConfirmations/SendCancellationConfirmationsCommandHandler.cs:8` |
| Billing | `Marketing.Contracts` | `Modules/Billing/Application/Commands/ProcessBillingWebhook/BillingWebhookPremiumRoleSyncer.cs:2` |
| Billing | `Users.Contracts` | `Modules/Billing/Application/Commands/CancelSubscription/CancelSubscriptionCommandHandler.cs:10` |
| Billing | `Users.Domain.Contracts` | `Modules/Billing/Application/Commands/CancelSubscription/CancelSubscriptionCommandHandler.cs:12` |
| Admin | `Billing.Contracts` | `Modules/Admin/Application/Queries/GetAdminMcpAccountSupport/GetAdminMcpAccountSupportQueryHandler.cs:5` |
| Admin | `Billing.Domain.Contracts` | `Modules/Admin/Application/Models/AdminUserPremiumAccessModel.cs:2` |

## Source Areas

- `Modules/Billing/Application`
- `Modules/Billing/Application.Abstractions`
- `Modules/Billing/Infrastructure/Providers`
- `Modules/Billing/Presentation`

## HTTP Surface

### BillingController

Source: `Modules/Billing/Presentation/Controllers/BillingController.cs`

- `GET /api/v{version:apiVersion}/billing/overview`
- `POST /api/v{version:apiVersion}/billing/trial`
- `POST /api/v{version:apiVersion}/billing/checkout-session`
- `POST /api/v{version:apiVersion}/billing/portal-session`
- `POST /api/v{version:apiVersion}/billing/cancel`
- `POST /api/v{version:apiVersion}/billing/cancellations/{cancellationId:guid}/feedback`

### BillingWebhookController

Source: `Modules/Billing/Presentation/Controllers/BillingWebhookController.cs`

- `POST /api/v{version:apiVersion}/billing/webhooks/{provider}`

### TelegramStarsController

Source: `Modules/Billing/Presentation/Controllers/TelegramStarsController.cs`

- `POST /api/v{version:apiVersion}/billing/telegram-stars/updates`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: BillingSubscription, BillingPayment, BillingWebhookEvent, BillingCancellation
- Public contract files: 37
- Observed external consumer groups: 4
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 40
- Interfaces: 16
- DTO/read-model/projection types: 16
- Enums: 1
- Exported repository-shaped contracts: 7
- Contracts referencing domain entities: 5
- `IBillingCancellationRepository` references `BillingCancellation` in `Modules/Billing/Application.Abstractions/Common/IBillingCancellationRepository.cs`
- `IBillingPaymentReadRepository` references `BillingPayment` in `Modules/Billing/Application.Abstractions/Common/IBillingPaymentReadRepository.cs`
- `IBillingPaymentWriteRepository` references `BillingPayment` in `Modules/Billing/Application.Abstractions/Common/IBillingPaymentWriteRepository.cs`
- `IBillingSubscriptionWriteRepository` references `BillingSubscription` in `Modules/Billing/Application.Abstractions/Common/IBillingSubscriptionWriteRepository.cs`
- `IBillingWebhookEventWriteRepository` references `BillingWebhookEvent` in `Modules/Billing/Application.Abstractions/Common/IBillingWebhookEventWriteRepository.cs`
- `class BillingErrors`
- `class BillingInputLimits`
- `class BillingPaymentAlreadyExistsException`
- `class BillingWebhookEventAlreadyProcessedException`
- `enum TelegramMessageDeliveryResult`
- `interface IBillingCancellationRepository`
- `interface IBillingCheckoutLock`
- `interface IBillingPaymentReadRepository`
- `interface IBillingPaymentWriteRepository`
- `interface IBillingProviderGateway`
- `interface IBillingProviderGatewayAccessor`
- `interface IBillingPublicConfigProvider`
- `interface IBillingRecurringProviderGateway`
- `interface IBillingSubscriptionReadModelRepository`
- `interface IBillingSubscriptionWriteRepository`
- `interface IBillingTelegramMessageSender`
- `interface IBillingTransactionRunner`
- `interface IBillingWebhookEventReadRepository`
- `interface IBillingWebhookEventWriteRepository`
- `interface IPaddleNotificationRecoveryGateway`
- `interface ITelegramStarsBotAuthenticator`
- `record Approved`
- `record BillingCancellationEmailCandidateModel`
- `record BillingCancellationRequestModel`
- `record BillingCancellationSnapshotModel`
- `record BillingCancellationTelegramCandidateModel`
- `record BillingCancellationTelegramSnapshotModel`
- `record BillingCheckoutSessionModel`
- `record BillingCheckoutSessionRequestModel`
- `record BillingPortalSessionModel`
- ... 10 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 75 matching test files across 7 layers.
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/BillingCancellationEmailJobTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/BillingCancellationTransportTests.cs`
- [application] `Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.AccessRevocationSecurityTests.cs`
- [domain] `Modules/Billing/tests/FoodDiary.Modules.Billing.Domain.Tests/BillingCancellationBoundaryTests.cs`
- [infrastructure] `Modules/Billing/tests/FoodDiary.Modules.Billing.Infrastructure.Tests/Integrations/BillingProviderGatewayAccessorTests.cs`
- [presentation] `Modules/Billing/tests/FoodDiary.Modules.Billing.Presentation.Tests/BillingCancellationControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/BillingModuleExtractionTests.cs`
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/BillingCancellationTelegramJobTests.cs`
- [integration] `Hosts/tests/FoodDiary.Web.Api.IntegrationTests/BillingSecurityIntegrationTests.cs`
- [application] `Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.BaselineRegressionTests.cs`
- [domain] `Modules/Billing/tests/FoodDiary.Modules.Billing.Domain.Tests/BillingCancellationTests.cs`
- [infrastructure] `Modules/Billing/tests/FoodDiary.Modules.Billing.Infrastructure.Tests/Integrations/BillingPublicConfigProviderTests.cs`
- [presentation] `Modules/Billing/tests/FoodDiary.Modules.Billing.Presentation.Tests/BillingControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/BillingWebhookStateUsageTests.cs`
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/BillingRecoveryJobsTests.cs`
- [application] `Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.CancellationBoundaryTests.cs`
- [domain] `Modules/Billing/tests/FoodDiary.Modules.Billing.Domain.Tests/BillingIdContractTests.cs`
- [infrastructure] `Modules/Billing/tests/FoodDiary.Modules.Billing.Infrastructure.Tests/Integrations/TelegramStarsPublicConfigTests.cs`
- [presentation] `Modules/Billing/tests/FoodDiary.Modules.Billing.Presentation.Tests/BillingHttpMappingsTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/BillingCancellationRepositoryBoundaryTests.cs`
- [other] `Hosts/tests/FoodDiary.Telegram.Bot.Tests/BillingOverviewContractTests.cs`
- [application] `Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.CancellationEmailBoundaries.cs`
- [domain] `Modules/Billing/tests/FoodDiary.Modules.Billing.Domain.Tests/BillingMetadataJsonBoundaryTests.cs`
- [infrastructure] `Modules/Billing/tests/FoodDiary.Modules.Billing.Infrastructure.Tests/Services/BillingGatewayResilienceTests.cs`
- [presentation] `Modules/Billing/tests/FoodDiary.Modules.Billing.Presentation.Tests/BillingWebhookControllerTests.cs`
- [integration] `Platform/tests/FoodDiary.Infrastructure.IntegrationTests/Integration/BillingCancellationTelegramRepositoryTests.cs`
- [application] `Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.CancellationEmailTests.cs`
- [domain] `Modules/Billing/tests/FoodDiary.Modules.Billing.Domain.Tests/BillingPaymentAmountBoundaryTests.cs`
- [infrastructure] `Modules/Billing/tests/FoodDiary.Modules.Billing.Infrastructure.Tests/Services/BillingGatewayTests.CancellationBoundaryTests.cs`
- [application] `Modules/Billing/tests/FoodDiary.Modules.Billing.Application.Tests/Billing/BillingFeatureTests.CancellationTelegramTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
