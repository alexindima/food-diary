using FoodDiary.Modules.WeeklyGoals.Infrastructure;
using FoodDiary.Modules.Wearables.Infrastructure;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Modules.Usda.Infrastructure;
using FoodDiary.Modules.Products.Infrastructure;
using FoodDiary.Modules.RecentItems.Infrastructure;
using FoodDiary.Modules.Recipes.Infrastructure;
using FoodDiary.Modules.Recipes.Infrastructure.Moderation;
using FoodDiary.Modules.Meals.Infrastructure;
using FoodDiary.Modules.Marketing.Infrastructure;
using FoodDiary.Modules.Notifications.Application;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Infrastructure;
using FoodDiary.Modules.Notifications.Infrastructure;
using FoodDiary.Modules.OpenFoodFacts.Infrastructure;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Modules.Images.Infrastructure;
using FoodDiary.Modules.Identity.Infrastructure;
using FoodDiary.Modules.Images.Application;
using FoodDiary.Modules.Identity.Application;
using FoodDiary.Modules.Gamification.Infrastructure;
using FoodDiary.Authentication.Infrastructure;

using FoodDiary.Modules.Billing.Infrastructure.Providers;
using FoodDiary.Modules.Billing.Infrastructure;
using FoodDiary.Modules.Ai.Infrastructure;
using FoodDiary.Modules.Admin.Infrastructure;
using FoodDiary.ReadModel.Composition;

using FoodDiary.Modules.Export.Infrastructure;

using FoodDiary.Application.Runtime;
using FoodDiary.Modules.Dietologist.Infrastructure;
using FoodDiary.Modules.Fasting.Infrastructure;
using FoodDiary.Modules.AiPromptTemplates.Infrastructure;
using FoodDiary.Modules.EmailTemplates.Infrastructure;
using FoodDiary.Modules.FeatureRollouts.Infrastructure;
using FoodDiary.Modules.Favorites.Infrastructure;

using FoodDiary.Infrastructure;
using FoodDiary.Modules.Admin.Infrastructure.Integrations;
using FoodDiary.Email.MailRelay;
using FoodDiary.JobManager.Services;
using Hangfire;
using Hangfire.PostgreSql;
using System.Diagnostics.CodeAnalysis;

HostApplicationBuilder builder = Host.CreateApplicationBuilder(args);
Program.ConfigureServices(builder);

IHost app = builder.Build();
await app.RunAsync();

[ExcludeFromCodeCoverage]
public partial class Program {
    public static void ConfigureServices(HostApplicationBuilder builder) {
        builder.Services.AddApplicationRuntime();
        builder.Services.AddAiModule();
        builder.Services.AddDietologistModule();
        builder.Services.AddFastingModule();
        builder.Services.AddFavoritesModule();
        builder.Services.AddGamificationModule();
        builder.Services.AddAiPromptTemplatesModule();
        builder.Services.AddEmailTemplatesModule();
        builder.Services.AddIdentityModule();
        builder.Services.AddImagesModule();
        builder.Services.AddWeeklyGoalsModule();
        builder.Services.AddNotificationsModule().AddNotificationsInfrastructure(builder.Configuration);
        builder.Services.AddUsersModule().AddReadModelComposition();
        builder.Services.AddBillingModule();
        builder.Services.AddMarketingModule();
        builder.Services.AddMealsModule();
        builder.Services.AddRecentItemsModule();
        builder.Services.AddInfrastructure(builder.Configuration)
            .AddOutboxProcessing(builder.Configuration)
            .AddAuditInfrastructure()
            .AddEmailInfrastructure()
            .AddOutboxReplayManagement()
            .AddSharedAuthentication(builder.Configuration)
            .AddIdentityEmailOptions(builder.Configuration)
            .AddExportInfrastructure()
            .AddRecipesPersistence()
            .AddRecipePublicationWorker(builder.Configuration)
            .AddAdminPersistence()
            .AddFeatureRolloutsPersistence()
            .AddAdminMcpDraftCleanup()
            .AddIdentityPersistence()
            .AddIdentityAuthenticationInfrastructure()
            .AddProductsPersistence();
        builder.Services.AddImagesInfrastructure();
        builder.Services.AddBillingIntegrations(builder.Configuration)
            .AddAdminMailInboxIntegration(builder.Configuration)
            .AddMailRelayIntegration(builder.Configuration)
            .AddIdentityProvider(builder.Configuration)
            .AddImagesProvider(builder.Configuration)
            .AddAiProvider(builder.Configuration)
            .AddUsdaProvider(builder.Configuration)
            .AddOpenFoodFactsProvider(builder.Configuration)
            .AddWearablesProvider(builder.Configuration);
        builder.Services.AddDataProtection();
        builder.Services.AddNotificationResources();
        WeeklyAnalysisOptions weekly = builder.Configuration.GetSection("WeeklyNutritionAnalysis").Get<WeeklyAnalysisOptions>() ?? new WeeklyAnalysisOptions();
        WeeklyAnalysisScheduler.Monitor(weekly);
        builder.Services.AddWeeklyMicronutrientRead().AddWeeklyAnalysisPersistence(weekly);
        builder.Services.AddJobManagerServices(builder.Configuration);
        builder.Services.AddJobManagerOpenTelemetry(builder.Configuration);

        builder.Services.AddHangfire((_, config) => {
            string? connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
            if (string.IsNullOrWhiteSpace(connectionString)) {
                throw new InvalidOperationException("DefaultConnection must be supplied through environment variables or user secrets.");
            }

            config
                .UseSimpleAssemblyNameTypeSerializer()
                .UseRecommendedSerializerSettings()
                .UsePostgreSqlStorage(options => options.UseNpgsqlConnection(connectionString));
        });
        builder.Services.AddHangfireServer();
        builder.Services.AddSingleton<IRecurringJobRegistrationVerifier, HangfireRecurringJobRegistrationVerifier>();
        // Pollers do not depend on the Hangfire registration lock.
        builder.Services.AddHostedService<FoodRecognitionWorker>();
        builder.Services.AddHostedService<RecipeModerationWorker>();
        builder.Services.AddHostedService<RecurringJobsHostedService>();
    }
}
