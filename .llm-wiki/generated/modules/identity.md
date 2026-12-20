---
id: generated.module.identity
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Identity

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Identity/Application/FoodDiary.Modules.Identity.Application.csproj`
- Business-module dependencies: Notifications, Users
- Abstraction-contract dependencies: Notifications, Users
- Business-module consumers: Admin, Billing, Dashboard, Dietologist
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Identity | `Notifications.Contracts` | `Modules/Identity/Application/Authentication/Commands/GoogleLogin/GoogleLoginCommandHandler.cs:10` |
| Identity | `Users.Contracts` | `Modules/Identity/Application/Authentication/Commands/AcquireTelegramOperation/AcquireTelegramOperationCommandHandler.cs:3` |
| Identity | `Users.Domain.Contracts` | `Modules/Identity/Application/Authentication/Commands/AdminSsoExchange/AdminSsoExchangeCommandHandler.cs:12` |
| Admin | `Identity.Contracts` | `Modules/Admin/Application/Commands/ConfirmAdminMcpQaAccount/ConfirmAdminMcpQaAccountCommandHandler.cs:10` |
| Billing | `Identity.Contracts` | `Modules/Billing/Application/Commands/SendCancellationConfirmations/SendCancellationConfirmationsCommandHandler.cs:8` |
| Dashboard | `Identity.Contracts` | `Modules/Dashboard/Application/Commands/SendDashboardTestEmail/SendDashboardTestEmailCommandHandler.cs:2` |
| Dietologist | `Identity.Contracts` | `Modules/Dietologist/Application/Services/DietologistEmailSender.cs:1` |

## Source Areas

- `Modules/Identity/Application`
- `Modules/Identity/Application.Abstractions`
- `Modules/Identity/Domain`
- `Modules/Identity/Infrastructure`
- `Modules/Identity/Infrastructure/Providers`
- `Modules/Identity/PersistenceModel`
- `Modules/Identity/Presentation`
- `Modules/Identity/Presentation/Features/Auth`

## HTTP Surface

### AdminSsoController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AdminSsoController.cs`

- `POST /api/v{version:apiVersion}/auth/admin-sso/start`
- `POST /api/v{version:apiVersion}/auth/admin-sso/exchange`
- `POST /api/v{version:apiVersion}/auth/admin-sso/login`
- `POST /api/v{version:apiVersion}/auth/admin-sso/google`

### AuthFacebookController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthFacebookController.cs`

- `GET /api/v{version:apiVersion}/auth/facebook/configuration`
- `GET /api/v{version:apiVersion}/auth/facebook/status`
- `POST /api/v{version:apiVersion}/auth/facebook/start`
- `POST /api/v{version:apiVersion}/auth/facebook`
- `POST /api/v{version:apiVersion}/auth/facebook/link`

### AuthImpersonationController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthImpersonationController.cs`

- `POST /api/v{version:apiVersion}/auth/impersonation/exchange`

### AuthPasskeysController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthPasskeysController.cs`

- `POST /api/v{version:apiVersion}/auth/passkeys/login/options`
- `POST /api/v{version:apiVersion}/auth/passkeys/login/verify`
- `POST /api/v{version:apiVersion}/auth/passkeys/register/options`
- `POST /api/v{version:apiVersion}/auth/passkeys/register/verify`
- `GET /api/v{version:apiVersion}/auth/passkeys`
- `DELETE /api/v{version:apiVersion}/auth/passkeys/{id:guid}`

### AuthPasswordController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthPasswordController.cs`

- `POST /api/v{version:apiVersion}/auth/password-reset/request`
- `POST /api/v{version:apiVersion}/auth/password-reset/confirm`

### AuthSessionController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthSessionController.cs`

- `POST /api/v{version:apiVersion}/auth/register`
- `POST /api/v{version:apiVersion}/auth/login`
- `POST /api/v{version:apiVersion}/auth/google`
- `POST /api/v{version:apiVersion}/auth/google/link`
- `POST /api/v{version:apiVersion}/auth/refresh`
- `POST /api/v{version:apiVersion}/auth/restore`
- `POST /api/v{version:apiVersion}/auth/verify-email`
- `POST /api/v{version:apiVersion}/auth/verify-email/resend`

### AuthSessionLifecycleController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthSessionLifecycleController.cs`

- `GET /api/v{version:apiVersion}/auth/sessions`
- `DELETE /api/v{version:apiVersion}/auth/sessions/{sessionId:guid}`
- `DELETE /api/v{version:apiVersion}/auth/sessions`
- `POST /api/v{version:apiVersion}/auth/logout`

### AuthTelegramBackupEmailController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthTelegramBackupEmailController.cs`

- `POST /api/v{version:apiVersion}/auth/telegram/backup-email/oidc/start`
- `POST /api/v{version:apiVersion}/auth/telegram/backup-email/oidc/complete`
- `POST /api/v{version:apiVersion}/auth/telegram/backup-email/verify`
- `POST /api/v{version:apiVersion}/auth/telegram/diary-transfer`

### AuthTelegramController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthTelegramController.cs`

- `POST /api/v{version:apiVersion}/auth/telegram/disconnect`
- `POST /api/v{version:apiVersion}/auth/telegram/disconnect/confirm`
- `POST /api/v{version:apiVersion}/auth/telegram/backup-email`
- `POST /api/v{version:apiVersion}/auth/telegram/unlink`
- `POST /api/v{version:apiVersion}/auth/telegram/verify`
- `POST /api/v{version:apiVersion}/auth/telegram/login-widget`
- `POST /api/v{version:apiVersion}/auth/telegram/link`
- `POST /api/v{version:apiVersion}/auth/telegram/bot/auth`

### AuthTelegramOnboardingController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthTelegramOnboardingController.cs`

- `GET /api/v{version:apiVersion}/auth/telegram/configuration`
- `POST /api/v{version:apiVersion}/auth/telegram/oidc/start`
- `POST /api/v{version:apiVersion}/auth/telegram/oidc/start-link`
- `POST /api/v{version:apiVersion}/auth/telegram/oidc/exchange`
- `POST /api/v{version:apiVersion}/auth/telegram/mini-app/begin`
- `POST /api/v{version:apiVersion}/auth/telegram/mini-app/begin-link`
- `POST /api/v{version:apiVersion}/auth/telegram/complete`
- `POST /api/v{version:apiVersion}/auth/telegram/complete-link`

### AuthTelegramUnlinkController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/AuthTelegramUnlinkController.cs`

- `POST /api/v{version:apiVersion}/auth/telegram/unlink/oidc/start`
- `POST /api/v{version:apiVersion}/auth/telegram/unlink/oidc/complete`

### BrowserSessionController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/BrowserSessionController.cs`

- `POST /api/v{version:apiVersion}/auth/session`

### TelegramOperationsController

Source: `Modules/Identity/Presentation/Features/Auth/Controllers/TelegramOperationsController.cs`

- `POST /api/v{version:apiVersion}/auth/telegram/bot/operations`
- `GET /api/v{version:apiVersion}/auth/telegram/bot/operations/ready`
- `POST /api/v{version:apiVersion}/auth/telegram/bot/operations/{operationId:guid}/lease`
- `POST /api/v{version:apiVersion}/auth/telegram/bot/operations/{operationId:guid}/checkpoint`
- `POST /api/v{version:apiVersion}/auth/telegram/bot/operations/{operationId:guid}/resume`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: EmailTemplate, UserRefreshTokenSession, UserLoginEvent
- Public contract files: 67
- Observed external consumer groups: 7
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 67
- Interfaces: 32
- DTO/read-model/projection types: 2
- Enums: 2
- Exported repository-shaped contracts: 15
- Contracts referencing domain entities: 5
- `IEmailTemplateReadRepository` references `EmailTemplate` in `Modules/Identity/Application.Abstractions/Admin/Common/IEmailTemplateReadRepository.cs`
- `IEmailTemplateWriteRepository` references `EmailTemplate` in `Modules/Identity/Application.Abstractions/Admin/Common/IEmailTemplateWriteRepository.cs`
- `IRefreshTokenSessionReadRepository` references `UserRefreshTokenSession` in `Modules/Identity/Application.Abstractions/Authentication/Common/IRefreshTokenSessionReadRepository.cs`
- `IRefreshTokenSessionWriteRepository` references `UserRefreshTokenSession` in `Modules/Identity/Application.Abstractions/Authentication/Common/IRefreshTokenSessionWriteRepository.cs`
- `IUserLoginEventWriteRepository` references `UserLoginEvent` in `Modules/Identity/Application.Abstractions/Authentication/Common/IUserLoginEventWriteRepository.cs`
- `class JwtImpersonationClaimNames`
- `class JwtSecurityClaimNames`
- `class JwtTokenUseClaimNames`
- `class TelegramIdentityErrors`
- `enum AuthenticationCredentialKind`
- `enum PasswordLoginAttemptOutcome`
- `interface IAdminSsoService`
- `interface IAdminSsoSessionLock`
- `interface IAuthenticationSessionLifetimePolicy`
- `interface IAuthenticationTokenService`
- `interface IEmailTemplateReadModelRepository`
- `interface IEmailTemplateReadRepository`
- `interface IEmailTemplateRepository`
- `interface IEmailTemplateWriteRepository`
- `interface IEmailVerificationNotifier`
- `interface IFacebookAuthProvider`
- `interface IGoogleTokenValidator`
- `interface IJwtTokenGenerator`
- `interface IPasskeyProvider`
- `interface IPasskeyReadStore`
- `interface IPasswordLoginThrottle`
- `interface IRefreshTokenSessionReadModelRepository`
- `interface IRefreshTokenSessionReadRepository`
- `interface IRefreshTokenSessionRepository`
- `interface IRefreshTokenSessionWriteRepository`
- `interface ITelegramAssertionReplayGuard`
- `interface ITelegramAuthValidator`
- `interface ITelegramIdentityPolicy`
- `interface ITelegramLoginTicketStore`
- `interface ITelegramLoginWidgetValidator`
- ... 37 more type(s)

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 119 matching test files across 6 layers.
- [application] `Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/ActiveSessionManagementTests.cs`
- [domain] `Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/BrowserSessionStateGuardTests.cs`
- [integration] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.IntegrationTests/Integration/ActiveSessionProjectionIntegrationTests.cs`
- [infrastructure] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/Authentication/AdminSsoProtocolTests.cs`
- [presentation] `Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AdminMcpOAuthEndpointBoundaryTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/IdentityAuthenticationOwnershipTests.cs`
- [application] `Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationAdditionalValidatorTests.cs`
- [domain] `Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/EmailTemplateInvariantTests.cs`
- [integration] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.IntegrationTests/Integration/BrowserSessionActivityPersistenceTests.cs`
- [infrastructure] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/Authentication/AdminSsoServiceTests.cs`
- [presentation] `Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AdminSessionAuthorizationTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/IdentityModuleExtractionTests.cs`
- [application] `Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationCommandHandlerTests.AdminSso.cs`
- [domain] `Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/IdentifierCopyContractTests.cs`
- [integration] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.IntegrationTests/Integration/BrowserSessionRenewalMigrationTests.cs`
- [infrastructure] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/Authentication/IdentityAuthenticationRegistrationTests.cs`
- [presentation] `Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AdminSsoControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/IdentityOperationSemanticBoundaryTests.cs`
- [application] `Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationCommandHandlerTests.DisconnectTelegram.cs`
- [domain] `Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/RefreshTokenChronologyTests.cs`
- [integration] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.IntegrationTests/Integration/BrowserSessionRenewalPersistenceTests.cs`
- [infrastructure] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/Authentication/ImpersonationTokenIssuerTests.cs`
- [presentation] `Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AuthHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/IdentityPersistenceOwnershipTests.cs`
- [application] `Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationCommandHandlerTests.EmailVerification.cs`
- [domain] `Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/RefreshTokenOptionalMetadataTests.cs`
- [integration] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.IntegrationTests/Integration/PagedIdentityProjectionIntegrationTests.cs`
- [infrastructure] `Modules/Identity/tests/FoodDiary.Modules.Identity.Infrastructure.Tests/Authentication/JwtTokenGeneratorTests.cs`
- [presentation] `Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests/AuthImpersonationControllerTests.cs`
- [application] `Modules/Identity/tests/FoodDiary.Modules.Identity.Application.Tests/Authentication/AuthenticationCommandHandlerTests.ExternalLogin.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
