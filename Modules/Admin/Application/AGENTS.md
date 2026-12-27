# Admin Application Module Guidelines

## Scope

Rules for `Modules/Admin/Application/`.

## Boundary

- Own administration commands, queries, orchestration services, validation, and admin-facing models.
- Consume feature modules through explicit application-level capabilities and models.
- Read the account list through `IAdminUserPageReader` and a single account through `IAdminUserDetailReader`. Pass one UTC instant to the reader and the Premium mapping. Use `UserAdministrationRoles` for allowed role names. Users enforces protected membership changes against the current account.
- Consume Identity through Contracts. Request impersonation tokens through IImpersonationTokenIssuer; generic JWT generation/validation stays internal to Identity. Preserve Admin authorization, target-role filtering, audit and handoff behavior.
- Consume ReportStatus through ContentReports Domain.Contracts.
- Consume BillingProviderNames through Billing Domain.Contracts and AchievementMetric through Gamification Domain.Contracts; do not reference these aggregate-bearing Domain projects.
- Keep persistence implementations, provider integrations, authorization transport, and HTTP mappings outside this module.
- Do not reference the core `FoodDiary.Application` project.

## Commands

- Build: `dotnet build Modules/Admin/Application/FoodDiary.Modules.Admin.Application.csproj`
- Tests: `dotnet test Modules/Admin/tests/FoodDiary.Modules.Admin.Application.Tests/FoodDiary.Modules.Admin.Application.Tests.csproj`
- Guardrails: `dotnet test Tooling/tests/FoodDiary.ArchitectureTests/FoodDiary.ArchitectureTests.csproj`

- Register application handlers via AddAdminApplication; hosts use Infrastructure AddAdminModule.
- Keep legacy FoodDiary.Application.Admin AssemblyName; use FoodDiary.Modules.Admin.Application namespaces.

Password reset requests session revocation through Users Contracts IUserSessionRevocationService. Admin must not acquire Identity session repository writes; Identity supplies the existing scoped implementation.

Consume RoleNames through Users Domain.Contracts; do not reference Users Domain for role constants. User mutation remains behind Users capabilities.

Use AchievementDefinitionLimits for validation. Content report mappings accept the owner read model; do not add an aggregate mapping overload.

Dispatch AI, lesson, achievement, content moderation, email-template and user-administration use cases through ISender and the supplying owner Contracts. Admin retains HTTP-facing normalization, authorization and orchestration. Nested owner mutations do not commit; Admin transactional commands retain final saving and post-commit actions.
