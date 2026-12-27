---
id: generated.module.users
kind: module
status: current
generated_by: .llm-wiki/tools/Build-LlmWikiModulePages.ps1
sources:
  - .llm-wiki/tools/Build-LlmWikiModulePages.ps1
  - .llm-wiki/generated/repository-catalog.json
  - docs/architecture/module-dependencies.json
  - docs/architecture/backend-modules.json
---

# Users

## Graph

- Origin: extracted-project
- Extracted project: `Modules/Users/Application/FoodDiary.Modules.Users.Application.csproj`
- Business-module dependencies: none observed
- Abstraction-contract dependencies: Images
- Business-module consumers: Admin, Ai, Billing, BodyMetrics, ContentReports, Cycles, DailyAdvices, Dashboard, Dietologist, Exercises, Export, Fasting, Favorites, FeatureRollouts, Gamification, Hydration, Identity, Images, Lessons, Marketing, MealPlanning, Meals, Notifications, Products, RecipeCommunity, Recipes, Statistics, Tdee, Usda, Wearables, WeeklyCheckIn, WeeklyGoals
- Host/adapter consumers: FoodDiary.Initializer, FoodDiary.JobManager, FoodDiary.Web.Api
- Evidence model: compile-time namespaces plus project/composition source evidence; runtime DI/reflection may be incomplete.

## Application Contract Imports

| Consumer | Contract surface | Example import |
| --- | --- | --- |
| Users | `Images.Contracts` | `Modules/Users/Application/Commands/UpdateUser/UpdateUserCommandHandler.cs:3` |
| Admin | `Users.Contracts` | `Modules/Admin/Application/AdminOperations/Commands/ConfirmAdminMcpOperation/ConfirmAdminMcpOperationCommandHandler.cs:12` |
| Admin | `Users.Domain.Contracts` | `Modules/Admin/Application/AdminOperations/Commands/ConfirmAdminMcpOperation/ConfirmAdminMcpOperationCommandHandler.cs:18` |
| Ai | `Users.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:2` |
| Ai | `Users.Domain.Contracts` | `Modules/Ai/Application/Commands/AnalyzeFoodImage/AnalyzeFoodImageCommandHandler.cs:4` |
| AiPromptTemplates | `Users.Domain.Contracts` | `Modules/AiPromptTemplates/Application/Commands/UpsertAiPrompt/UpsertAiPromptCommandHandler.cs:6` |
| Billing | `Users.Contracts` | `Modules/Billing/Application/Commands/CancelSubscription/CancelSubscriptionCommandHandler.cs:11` |
| Billing | `Users.Domain.Contracts` | `Modules/Billing/Application/Commands/CancelSubscription/CancelSubscriptionCommandHandler.cs:13` |
| BodyMetrics | `Users.Contracts` | `Modules/BodyMetrics/Application/WaistEntries/Commands/CreateWaistEntry/CreateWaistEntryCommandHandler.cs:2` |
| BodyMetrics | `Users.Domain.Contracts` | `Modules/BodyMetrics/Application/WaistEntries/Commands/CreateWaistEntry/CreateWaistEntryCommandHandler.cs:3` |
| ContentReports | `Users.Contracts` | `Modules/ContentReports/Application/Commands/CreateContentReport/CreateContentReportCommandHandler.cs:6` |
| ContentReports | `Users.Domain.Contracts` | `Modules/ContentReports/Application/Commands/CreateContentReport/CreateContentReportCommandHandler.cs:9` |
| Cycles | `Users.Contracts` | `Modules/Cycles/Application/Commands/ClearCycleDay/ClearCycleDayCommandHandler.cs:1` |
| Cycles | `Users.Domain.Contracts` | `Modules/Cycles/Application/Commands/ClearCycleDay/ClearCycleDayCommandHandler.cs:10` |
| DailyAdvices | `Users.Contracts` | `Modules/DailyAdvices/Application/Queries/GetDailyAdvice/GetDailyAdviceQueryHandler.cs:7` |
| DailyAdvices | `Users.Domain.Contracts` | `Modules/DailyAdvices/Application/Queries/GetDailyAdvice/GetDailyAdviceQueryHandler.cs:9` |
| Dashboard | `Users.Contracts` | `Modules/Dashboard/Application/Common/IDashboardUserContextService.cs:2` |
| Dashboard | `Users.Domain.Contracts` | `Modules/Dashboard/Application/Common/IDashboardUserContextService.cs:4` |
| Dietologist | `Users.Contracts` | `Modules/Dietologist/Application/AttentionSignals/Commands/SetAttentionSignalState/SetAttentionSignalStateCommandHandler.cs:8` |
| Dietologist | `Users.Domain.Contracts` | `Modules/Dietologist/Application/AttentionSignals/AttentionSignalAudit.cs:5` |
| EmailTemplates | `Users.Domain.Contracts` | `Modules/EmailTemplates/Application/Commands/UpsertEmailTemplate/UpsertEmailTemplateCommandHandler.cs:7` |
| Exercises | `Users.Contracts` | `Modules/Exercises/Application/Commands/CreateExerciseEntry/CreateExerciseEntryCommandHandler.cs:8` |
| Exercises | `Users.Domain.Contracts` | `Modules/Exercises/Application/Commands/CreateExerciseEntry/CreateExerciseEntryCommandHandler.cs:11` |
| Export | `Users.Contracts` | `Modules/Export/Application/Commands/ConfirmCycleExport/ConfirmCycleExportCommandHandler.cs:6` |
| Export | `Users.Domain.Contracts` | `Modules/Export/Application/Queries/ExportDiary/ExportDiaryQueryHandler.cs:14` |
| Fasting | `Users.Contracts` | `Modules/Fasting/Application/Commands/EndFasting/EndFastingCommandHandler.cs:7` |
| Fasting | `Users.Domain.Contracts` | `Modules/Fasting/Application/Commands/EndFasting/EndFastingCommandHandler.cs:8` |
| Favorites | `Users.Contracts` | `Modules/Favorites/Application/FavoriteMeals/Commands/AddFavoriteMeal/AddFavoriteMealCommandHandler.cs:1` |
| Favorites | `Users.Domain.Contracts` | `Modules/Favorites/Application/FavoriteMeals/Commands/AddFavoriteMeal/AddFavoriteMealCommandHandler.cs:11` |
| FeatureRollouts | `Users.Contracts` | `Modules/FeatureRollouts/Application/Commands/SetAdminTester/SetAdminTesterCommandHandler.cs:5` |
| FeatureRollouts | `Users.Domain.Contracts` | `Modules/FeatureRollouts/Application/Commands/SetAdminTester/SetAdminTesterCommandHandler.cs:7` |
| Gamification | `Users.Contracts` | `Modules/Gamification/Application/Commands/ReconcileAchievements/ReconcileAchievementsCommandHandler.cs:1` |
| Gamification | `Users.Domain.Contracts` | `Modules/Gamification/Application/Commands/ReconcileAchievements/ReconcileAchievementsCommandHandler.cs:10` |
| Hydration | `Users.Contracts` | `Modules/Hydration/Application/Commands/CreateHydrationEntry/CreateHydrationEntryCommandHandler.cs:1` |
| Hydration | `Users.Domain.Contracts` | `Modules/Hydration/Application/Commands/CreateHydrationEntry/CreateHydrationEntryCommandHandler.cs:14` |
| Identity | `Users.Contracts` | `Modules/Identity/Application/Authentication/Commands/AcquireTelegramOperation/AcquireTelegramOperationCommandHandler.cs:3` |
| Identity | `Users.Domain.Contracts` | `Modules/Identity/Application/Authentication/Commands/AdminSsoExchange/AdminSsoExchangeCommandHandler.cs:12` |
| Images | `Users.Contracts` | `Modules/Images/Application/Commands/ConfirmUpload/ConfirmImageUploadCommandHandler.cs:2` |
| Images | `Users.Domain.Contracts` | `Modules/Images/Application/Commands/ConfirmUpload/ConfirmImageUploadCommandHandler.cs:9` |
| Lessons | `Users.Contracts` | `Modules/Lessons/Application/Commands/MarkLessonRead/MarkLessonReadCommandHandler.cs:7` |
| Lessons | `Users.Domain.Contracts` | `Modules/Lessons/Application/Commands/MarkLessonRead/MarkLessonReadCommandHandler.cs:9` |
| Marketing | `Users.Contracts` | `Modules/Marketing/Application/Commands/RecordMarketingAttribution/RecordMarketingAttributionCommandHandler.cs:9` |
| Marketing | `Users.Domain.Contracts` | `Modules/Marketing/Application/Commands/RecordMarketingAttribution/RecordMarketingAttributionCommand.cs:1` |
| MealPlanning | `Users.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AdoptMealPlan/AdoptMealPlanCommandHandler.cs:7` |
| MealPlanning | `Users.Domain.Contracts` | `Modules/MealPlanning/Application/MealPlans/Commands/AdoptMealPlan/AdoptMealPlanCommandHandler.cs:10` |
| Meals | `Users.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:16` |
| Meals | `Users.Domain.Contracts` | `Modules/Meals/Application/Commands/CorrectMeal/CorrectMealCommandHandler.cs:17` |
| Notifications | `Users.Contracts` | `Modules/Notifications/Application/Commands/DeliverTestNotification/DeliverTestNotificationCommandHandler.cs:1` |
| Notifications | `Users.Domain.Contracts` | `Modules/Notifications/Application/Commands/DeliverTestNotification/DeliverTestNotificationCommandHandler.cs:6` |
| Products | `Users.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductCommandHandler.cs:11` |
| Products | `Users.Domain.Contracts` | `Modules/Products/Application/Commands/CreateProduct/CreateProductValuePreparer.cs:9` |
| RecipeCommunity | `Users.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:8` |
| RecipeCommunity | `Users.Domain.Contracts` | `Modules/RecipeCommunity/Application/RecipeComments/Commands/CreateRecipeComment/CreateRecipeCommentCommandHandler.cs:11` |
| Recipes | `Users.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:11` |
| Recipes | `Users.Domain.Contracts` | `Modules/Recipes/Application/Commands/CreateRecipe/CreateRecipeCommandHandler.cs:2` |
| Statistics | `Users.Contracts` | `Modules/Statistics/Application/Queries/GetDiaryStatistics/GetDiaryStatisticsQueryHandler.cs:7` |
| Statistics | `Users.Domain.Contracts` | `Modules/Statistics/Application/Queries/GetDiaryStatistics/GetDiaryStatisticsQueryHandler.cs:11` |
| Tdee | `Users.Contracts` | `Modules/Tdee/Application/Queries/GetTdeeInsight/GetTdeeInsightQueryHandler.cs:5` |
| Tdee | `Users.Domain.Contracts` | `Modules/Tdee/Application/Common/CalculationDesiredWeight.cs:1` |
| Usda | `Users.Contracts` | `Modules/Usda/Application/Commands/LinkProductToUsdaFood/LinkProductToUsdaFoodCommandHandler.cs:7` |
| Usda | `Users.Domain.Contracts` | `Modules/Usda/Application/Commands/LinkProductToUsdaFood/LinkProductToUsdaFoodCommandHandler.cs:8` |
| Wearables | `Users.Contracts` | `Modules/Wearables/Application/Commands/ConnectWearable/ConnectWearableCommandHandler.cs:3` |
| Wearables | `Users.Domain.Contracts` | `Modules/Wearables/Application/Commands/ConnectWearable/ConnectWearableCommandHandler.cs:9` |
| WeeklyCheckIn | `Users.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/MarkWeeklyAnalysisViewed/MarkWeeklyAnalysisViewedCommandHandler.cs:3` |
| WeeklyCheckIn | `Users.Domain.Contracts` | `Modules/WeeklyCheckIn/Application/Commands/MarkWeeklyAnalysisViewed/MarkWeeklyAnalysisViewedCommandHandler.cs:4` |
| WeeklyGoals | `Users.Contracts` | `Modules/WeeklyGoals/Application/Commands/UpsertWeeklyGoal/UpsertWeeklyGoalCommandHandler.cs:5` |
| WeeklyGoals | `Users.Domain.Contracts` | `Modules/WeeklyGoals/Application/Commands/UpsertWeeklyGoal/UpsertWeeklyGoalCommandHandler.cs:11` |

## Source Areas

- `Modules/Users/Application`
- `Modules/Users/Application.Abstractions`
- `Modules/Users/Contracts`
- `Modules/Users/PersistenceModel`
- `Modules/Users/Presentation`

## HTTP Surface

### UserActivityController

Source: `Modules/Users/Presentation/Controllers/UserActivityController.cs`

- `POST /api/v{version:apiVersion}/users/activity`

### UserAiConsentController

Source: `Modules/Users/Presentation/Controllers/UserAiConsentController.cs`

- `POST /api/v{version:apiVersion}/users/ai-consent`
- `DELETE /api/v{version:apiVersion}/users/ai-consent`

### UserOverviewController

Source: `Modules/Users/Presentation/Controllers/UserOverviewController.cs`

- `GET /api/v{version:apiVersion}/users/overview`

### UserPrivacyController

Source: `Modules/Users/Presentation/Controllers/UserPrivacyController.cs`

- `GET /api/v{version:apiVersion}/users/privacy`
- `PUT /api/v{version:apiVersion}/users/privacy`

### UsersController

Source: `Modules/Users/Presentation/Controllers/UsersController.cs`

- `GET /api/v{version:apiVersion}/users/info`
- `PATCH /api/v{version:apiVersion}/users/info`
- `PATCH /api/v{version:apiVersion}/users/preferences/appearance`
- `GET /api/v{version:apiVersion}/users/desired-weight`
- `PUT /api/v{version:apiVersion}/users/desired-weight`
- `GET /api/v{version:apiVersion}/users/desired-waist`
- `PUT /api/v{version:apiVersion}/users/desired-waist`
- `DELETE /api/v{version:apiVersion}/users`

### UsersPasswordController

Source: `Modules/Users/Presentation/Controllers/UsersPasswordController.cs`

- `PATCH /api/v{version:apiVersion}/users/password`
- `PATCH /api/v{version:apiVersion}/users/password/set`

### WaistGoalsController

Source: `Modules/Users/Presentation/Controllers/WaistGoalsController.cs`

- `GET /api/v{version:apiVersion}/users/waist-goals/page`

### WeightGoalsController

Source: `Modules/Users/Presentation/Controllers/WeightGoalsController.cs`

- `GET /api/v{version:apiVersion}/users/weight-goals/page`

### GoalsController

Source: `Modules/Users/Presentation/Goals/Controllers/GoalsController.cs`

- `GET /api/v{version:apiVersion}/goals`
- `PATCH /api/v{version:apiVersion}/goals`

## Boundary Health

- Role: aggregate-owner
- Physical isolation: module-root
- Architecture guardrails: project-reference-matrix-and-module-boundary-tests
- Declared owned entities: User, Role, UserRole, UserRoleAuditEvent, WeightGoal, WaistGoal
- Public contract files: 156
- Observed external consumer groups: 35
- Foreign repositories acquired: guarded where enforcement is explicit; otherwise not inferred from this page

## Public Surface

- Public contract types: 156
- Interfaces: 62
- DTO/read-model/projection types: 48
- Enums: 3
- Exported repository-shaped contracts: 10
- Contracts referencing domain entities: 7
- `IUserAdminReadRepository` references `User` in `Modules/Users/Application.Abstractions/Common/IUserAdminReadRepository.cs`
- `IUserFacebookIdentityRepository` references `User` in `Modules/Users/Application.Abstractions/Common/IUserFacebookIdentityRepository.cs`
- `IUserGoogleIdentityRepository` references `User` in `Modules/Users/Application.Abstractions/Common/IUserGoogleIdentityRepository.cs`
- `IUserLookupRepository` references `User` in `Modules/Users/Application.Abstractions/Common/IUserLookupRepository.cs`
- `IUserPremiumActivationService` references `Role`, `User` in `Modules/Users/Application.Abstractions/Common/IUserPremiumActivationService.cs`
- `IUserRoleCatalogService` references `Role` in `Modules/Users/Application.Abstractions/Common/IUserRoleCatalogService.cs`
- `IUserWriteRepository` references `User`, `UserRoleAuditEvent` in `Modules/Users/Application.Abstractions/Common/IUserWriteRepository.cs`
- `class CurrentUserAccessResolver`
- `class PersonalDataArchiveLimitException`
- `class UserAuthenticationErrors`
- `class UserCalendar`
- `class UserErrors`
- `class UserIdParser`
- `enum UserAccountStatusFilter`
- `enum UserAdministrationSort`
- `enum UserPasswordResetIssueStatus`
- `interface ICurrentUserAccessService`
- `interface IDietologistRoleGrant`
- `interface IPendingBodyGoalReader`
- `interface IPersonalDataArchiveReader`
- `interface IProfileDietologistReadService`
- `interface IProfileNotificationReadService`
- `interface ITelegramDiaryContentTransfer`
- `interface ITelegramDiaryTransferReader`
- `interface IUserAccessTokenSecurityReader`
- `interface IUserAccountRestoration`
- `interface IUserActivityRepository`
- `interface IUserAdminReadModelRepository`
- `interface IUserAdminReadRepository`
- `interface IUserAiProfileReadService`
- `interface IUserAnalysisAccess`
- `interface IUserAuthenticationIdentityService`
- `interface IUserAuthenticationRegistrationService`
- `interface IUserBillingProfileReadModelRepository`
- `interface IUserBodyMetricHistoryReadService`
- `interface IUserCalendarAchievementEvaluationRequest`
- `interface IUserCalendarProfileReadService`
- ... 126 more type(s)

## Extraction Readiness

- Abstraction-owned profile-read consumers: 9 across 1 group(s)
- Implementation-owned IUserContextService consumers: 16 across 1 group(s)
- Consumers receiving the User aggregate: 0
- Consumers with aggregate mutation access: 13
- Composition registrations: 1
- Remaining blocker classes: 2
- Extraction readiness: partial; migrate legacy aggregate/mutation consumers

| Consumer | Contract | Owning assembly | Methods/data | Access | Extraction |
| --- | --- | --- | --- | --- | --- |
| Users | IUserContextService | FoodDiary.Modules.Users.Application | EnsureCanAccessAsync, GetAccessibleUserAsync, UpdateUserAsync => Task, Task<Result<User>> | mutation, narrow-read-or-access | migration-required |

## Focused Tests

Test paths below are discovery evidence, not proof that a boundary assertion executed or passed.

Showing 30 of 122 matching test files across 6 layers.
- [other] `Hosts/tests/FoodDiary.JobManager.Tests/UserSessionCleanupJobTests.cs`
- [application] `Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/AiConsentTests.cs`
- [domain] `Modules/Users/tests/FoodDiary.Modules.Users.Domain.Tests/ActivityLevelContractTests.cs`
- [integration] `Modules/Users/tests/FoodDiary.Modules.Users.Infrastructure.IntegrationTests/Integration/DetachedPrivacyConsentPersistenceTests.cs`
- [presentation] `Modules/Users/tests/FoodDiary.Modules.Users.Presentation.Tests/Development/OwnedFixtureCleanupTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/UsersAdministrationReaderOwnershipTests.cs`
- [application] `Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/Authentication/SecretInputLimitValidatorTests.cs`
- [domain] `Modules/Users/tests/FoodDiary.Modules.Users.Domain.Tests/BmrCalculationInputTests.cs`
- [integration] `Modules/Users/tests/FoodDiary.Modules.Users.Infrastructure.IntegrationTests/Integration/FacebookIdentityIntegrationTests.cs`
- [presentation] `Modules/Users/tests/FoodDiary.Modules.Users.Presentation.Tests/GoalsControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/UsersIdentityContractAssemblyTests.cs`
- [application] `Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/CleanupDeletedUsersCommandHandlerTests.cs`
- [domain] `Modules/Users/tests/FoodDiary.Modules.Users.Domain.Tests/CopiedUserUpdateTests.cs`
- [integration] `Modules/Users/tests/FoodDiary.Modules.Users.Infrastructure.IntegrationTests/Integration/PremiumAccessEndPersistenceTests.cs`
- [presentation] `Modules/Users/tests/FoodDiary.Modules.Users.Presentation.Tests/GoalsHttpMappingsTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/UsersIdentityContractOwnershipTests.cs`
- [application] `Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/Commands/StartUserPremiumTrial/StartUserPremiumTrialCommandHandlerTests.cs`
- [domain] `Modules/Users/tests/FoodDiary.Modules.Users.Domain.Tests/FastingReminderSettingsTests.cs`
- [integration] `Modules/Users/tests/FoodDiary.Modules.Users.Infrastructure.IntegrationTests/Integration/SessionPrincipalProjectionIntegrationTests.cs`
- [presentation] `Modules/Users/tests/FoodDiary.Modules.Users.Presentation.Tests/UpdateUserHttpRequestJsonTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/UsersModuleExtractionTests.cs`
- [application] `Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/CurrentUserAccessPolicyTests.cs`
- [domain] `Modules/Users/tests/FoodDiary.Modules.Users.Domain.Tests/MiscDomainInvariantTests.cs`
- [integration] `Modules/Users/tests/FoodDiary.Modules.Users.Infrastructure.IntegrationTests/Integration/SystemContentOwnerRepositoryIntegrationTests.cs`
- [presentation] `Modules/Users/tests/FoodDiary.Modules.Users.Presentation.Tests/UserAiConsentControllerTests.cs`
- [architecture-boundary] `Tooling/tests/FoodDiary.ArchitectureTests/UsersRepositoryOwnershipTests.cs`
- [application] `Modules/Users/tests/FoodDiary.Modules.Users.Application.Tests/EmailCodeIdentityTests.cs`
- [domain] `Modules/Users/tests/FoodDiary.Modules.Users.Domain.Tests/PersonalReminderPreferencesTests.cs`
- [integration] `Modules/Users/tests/FoodDiary.Modules.Users.Infrastructure.IntegrationTests/Integration/TelegramIdentityConflictTests.cs`
- [presentation] `Modules/Users/tests/FoodDiary.Modules.Users.Presentation.Tests/UserHttpMappingsTests.cs`

## Working Rule

Use this page for discovery only. Read the nearest scoped `AGENTS.md` and
verify behavior in source code, tests, and API contract snapshots before
changing the module.
