using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Users.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Application;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace FoodDiary.Modules.Users.Infrastructure;

public static class UsersModuleRegistration {
    public static IServiceCollection AddUsersModule(this IServiceCollection services) =>
        services.AddUsersApplication().AddUsersPersistence();

    public static IServiceCollection AddUsersPersistence(this IServiceCollection services) {
        services.AddScoped(provider => {
            IModuleContextFactory factory = provider.GetRequiredService<IModuleContextFactory>();
            return factory.CreateModuleContext<UsersDbContext>(options => new UsersDbContext(
                new DbContextOptionsBuilder<UsersDbContext>(options).AddInterceptors(
                    new TelegramIdentityConflictInterceptor(), new PasswordlessIdentityConflictInterceptor(), new UserProfileWriteGuardInterceptor()).Options),
                saveOrder: PersistenceSaveOrder.AccountPrincipals);
        });
        services.TryAddEnumerable(ServiceDescriptor.Scoped<ISaveChangesInterceptor, TelegramIdentityConflictInterceptor>());
        services.TryAddEnumerable(ServiceDescriptor.Scoped<ISaveChangesInterceptor, PasswordlessIdentityConflictInterceptor>());
        services.AddScoped<UserProfileProjectionService>(provider => new UserProfileProjectionService(
            provider.GetRequiredService<UsersDbContext>().Users, CreateTransactionSynchronizer(provider),
            provider.GetService<TimeProvider>(), provider.GetService<IReadSnapshotExecutor>()));
        services.AddScoped<UserRelatedDataReadService>(provider => new UserRelatedDataReadService(
            provider.GetRequiredService<UsersDbContext>().Users, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserFastingReminderReadService>(static provider => provider.GetRequiredService<UserRelatedDataReadService>());
        services.AddScoped<IUserCommentAuthorReadService>(static provider => provider.GetRequiredService<UserRelatedDataReadService>());
        services.AddScoped<ICurrentUserAccessService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserLocalDayReader>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserBillingProfileReadModelRepository>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserAiProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserDashboardProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserCalendarProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserDiaryGoalsReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserEmailRecipientReader>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserConfirmationProfileReader>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserDailyGoalsReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserDietologistProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserClientGoalsReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserLanguageReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserGamificationProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserHydrationProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserNotificationProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserTdeeProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped<IUserWeeklyCheckInProfileReadService>(static provider => provider.GetRequiredService<UserProfileProjectionService>());
        services.AddScoped(provider => new UserBodyMetricHistoryReadService(
            provider.GetRequiredService<UsersDbContext>().Users, provider.GetRequiredService<UsersDbContext>().WeightGoals,
            provider.GetRequiredService<UsersDbContext>().WaistGoals, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserBodyMetricHistoryReadService>(static provider => provider.GetRequiredService<UserBodyMetricHistoryReadService>());
        services.AddScoped<IUserBodyMetricGoalReader>(static provider => provider.GetRequiredService<UserBodyMetricHistoryReadService>());
        services.AddScoped<IBodyGoalLock, BodyGoalLock>();
        services.AddScoped<IEmailLoginAccountStore, EmailLoginAccountStore>();
        services.AddScoped<UserRepository>(provider => new UserRepository(
            provider.GetRequiredService<UsersDbContext>().Users, provider.GetRequiredService<UsersDbContext>().UserRoleAuditEvents, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserRepository>(static provider => provider.GetRequiredService<UserRepository>());
        services.AddScoped<IUserLookupRepository>(static provider => provider.GetRequiredService<UserRepository>());
        services.AddScoped<IUserGoogleIdentityRepository>(static provider => provider.GetRequiredService<UserRepository>());
        services.AddScoped<IUserFacebookIdentityRepository>(static provider => provider.GetRequiredService<UserRepository>());
        services.AddScoped<IUserWriteRepository>(static provider => provider.GetRequiredService<UserRepository>());
        services.AddScoped<IUserActivityRepository>(provider => new UserActivityRepository(
            provider.GetRequiredService<UsersDbContext>().Database, CreateTransactionSynchronizer(provider)));
        services.AddScoped<UserAdministrationReadRepository>(provider => new UserAdministrationReadRepository(
            provider.GetRequiredService<UsersDbContext>().Users, provider.GetRequiredService<UsersDbContext>().UserRoles, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserAdminReadModelRepository>(static provider => provider.GetRequiredService<UserAdministrationReadRepository>());
        services.AddScoped<IUserAccessTokenSecurityReader>(provider => new UserAccessTokenSecurityReader(
            provider.GetRequiredService<UsersDbContext>().Users, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserSessionPrincipalReader>(provider => new UserSessionPrincipalReader(
            provider.GetRequiredService<UsersDbContext>().Users, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserRoleCatalogService>(provider => new UserRoleCatalogService(
            provider.GetRequiredService<UsersDbContext>().Roles, CreateTransactionSynchronizer(provider)));
        services.AddScoped(provider => new UserRoleMembershipService(
            provider.GetRequiredService<UsersDbContext>().Database, provider.GetRequiredService<UsersDbContext>().Users, provider.GetRequiredService<UsersDbContext>().Roles, provider.GetRequiredService<UsersDbContext>().UserRoles, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserRoleMembershipService>(static provider => provider.GetRequiredService<UserRoleMembershipService>());
        services.AddScoped<IDietologistRoleGrant>(static provider => provider.GetRequiredService<UserRoleMembershipService>());
        services.AddScoped<IUserCleanupService, UserCleanupService>();
        services.AddScoped<SystemContentOwnerProvisioner>();
        services.AddScoped<IUserPremiumTrialStore, UserPremiumTrialStore>();
        services.AddScoped<IUserBillingAccountLock, UserPremiumTrialStore>();
        services.AddScoped<IUserTelegramDiaryTransfer, UserTelegramDiaryTransfer>();
        services.AddScoped<IUserPrivacyStateReader, UserPrivacyStateReader>();
        services.AddScoped<IUserAnalysisAccess, UserAnalysisAccessService>();
        services.AddScoped<IUserAnalysisCoverageReader, UserAnalysisAccessService>();
        services.AddScoped<IUserAssistantAccess, UserAssistantAccessService>();
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserDataPurgeParticipant, AtomicCommandReceiptsUserDataPurgeParticipant>());
        return services;
    }

    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        UsersDbContext owned = provider.GetRequiredService<UsersDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
