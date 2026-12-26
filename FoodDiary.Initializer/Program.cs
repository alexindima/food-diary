using FoodDiary.Modules.WeeklyGoals.Infrastructure;
using FoodDiary.Modules.Wearables.Infrastructure;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Modules.Usda.Infrastructure;
using FoodDiary.Modules.Recipes.Infrastructure;
using FoodDiary.Modules.RecipeCommunity.Infrastructure;
using FoodDiary.Modules.RecentItems.Infrastructure;
using FoodDiary.Modules.Products.Infrastructure;
using FoodDiary.Modules.Products.Application.Commands.ImportUsdaCatalog;
using FoodDiary.Modules.Meals.Infrastructure;
using FoodDiary.Modules.Marketing.Infrastructure;
using FoodDiary.Modules.Notifications.Infrastructure;
using FoodDiary.Modules.MealPlanning.Infrastructure;
using FoodDiary.Modules.OpenFoodFacts.Infrastructure;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Modules.Gamification.Infrastructure;
using FoodDiary.Modules.Identity.Infrastructure;
using FoodDiary.Modules.Hydration.Infrastructure;
using FoodDiary.Modules.Lessons.Infrastructure;
using FoodDiary.Mediator;
using FoodDiary.Authentication.Infrastructure;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;

using FoodDiary.Modules.BodyMetrics.Infrastructure;
using FoodDiary.Modules.Billing.Infrastructure;
using FoodDiary.Modules.Admin.Infrastructure;
using FoodDiary.Modules.Ai.Infrastructure;
using FoodDiary.ReadModel.Composition;
using FoodDiary.Modules.Export.Infrastructure;

using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using FoodDiary.Application.Runtime;
using FoodDiary.Modules.Cycles.Infrastructure;
using FoodDiary.Modules.Dashboard.Application;

using FoodDiary.Modules.Dietologist.Infrastructure;
using FoodDiary.Modules.Exercises.Infrastructure;
using FoodDiary.Modules.Fasting.Infrastructure;
using FoodDiary.Modules.AiPromptTemplates.Infrastructure;
using FoodDiary.Modules.EmailTemplates.Infrastructure;
using FoodDiary.Modules.FeatureRollouts.Infrastructure;
using FoodDiary.Modules.Favorites.Infrastructure;
using FoodDiary.Modules.Identity.Application;
using FoodDiary.Modules.Images.Application;

using FoodDiary.Modules.Statistics.Application;

using FoodDiary.Modules.Tdee.Application;
using FoodDiary.Modules.Notifications.Application;

using FoodDiary.Modules.WeeklyCheckIn.Application;
using FoodDiary.Modules.DailyAdvices.Infrastructure;
using FoodDiary.Modules.ContentReports.Infrastructure;
using FoodDiary.Modules.Images.Infrastructure;

using FoodDiary.Modules.Export.Application;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Outbox.Management.Contracts.Common.Abstractions.Outbox;
using FoodDiary.Initializer;
using FoodDiary.Infrastructure;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

var command = InitializerCommand.Parse(args);
if (command is null) {
    PrintUsage();
    return 1;
}

HostApplicationBuilder builder = Host.CreateApplicationBuilder(args);
builder.ConfigureContainer(new DefaultServiceProviderFactory(new ServiceProviderOptions {
    ValidateOnBuild = false,
    ValidateScopes = builder.Environment.IsDevelopment(),
}));
Program.ConfigureConfiguration(builder, command, Directory.GetCurrentDirectory(),
    Environment.GetEnvironmentVariable("FOODDIARY_TASK_CONFIG"));

if (string.IsNullOrWhiteSpace(builder.Configuration.GetConnectionString("DefaultConnection"))) {
    Console.Error.WriteLine(
        "Initializer failed: DefaultConnection is not configured. Pass --connection-string, set FOODDIARY_ConnectionStrings__DefaultConnection, or provide appsettings in FoodDiary.Web.Api.");
    return 1;
}

Program.ConfigureServices(builder.Services, builder.Configuration, command);

using IHost host = builder.Build();
AsyncServiceScope scope = host.Services.CreateAsyncScope();
await using (scope) {
    FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();

    try {
        await ExecuteAsync(
            command,
            dbContext,
            scope.ServiceProvider,
            builder.Configuration);
        return 0;
    } catch (Exception exception) {
        Console.Error.WriteLine($"Initializer failed: {exception}");
        return 1;
    }
}

static async Task ExecuteAsync(
    InitializerCommand command,
    FoodDiaryDbContext dbContext,
    IServiceProvider services,
    IConfiguration configuration) {
    switch (command.Name) {
        case "list":
            await ListMigrationsAsync(dbContext);
            break;
        case "status":
            await PrintStatusAsync(dbContext);
            break;
        case "update":
            await UpdateDatabaseAsync(dbContext, command.TargetMigration);
            if (string.IsNullOrWhiteSpace(command.TargetMigration)) {
                await InitialAdminBootstrapper.BootstrapAsync(
                    services.GetRequiredService<ISender>(),
                    InitialAdminBootstrapOptions.FromConfiguration(configuration));
            }
            break;
        case "rollback":
            await RollbackDatabaseAsync(dbContext, command.TargetMigration);
            break;
        case "rollback-last":
            await RollbackLastMigrationAsync(dbContext);
            break;
        case "seed-usda":
            if (string.IsNullOrWhiteSpace(command.TargetMigration)) {
                throw new InvalidOperationException("seed-usda requires a path to the USDA CSV directory.");
            }
            if (command.Force) {
                await UsdaDataSeeder.ForceSeedAsync(dbContext, command.TargetMigration);
            } else {
                await UsdaDataSeeder.SeedAsync(dbContext, command.TargetMigration);
            }
            break;
        case "replay-outbox":
            await ReplayOutboxAsync(command, services.GetRequiredService<IOutboxDeadLetterReplayService>());
            break;
        case "import-usda-catalog":
            if (string.IsNullOrWhiteSpace(command.TargetMigration) || command.Force) {
                throw new InvalidOperationException("Use import-usda-catalog <manifest.json> [--dry-run].");
            }
            await services.GetRequiredService<UsdaCatalogImport>().RunAsync(command.TargetMigration, command.DryRun, CancellationToken.None);
            break;
        case "list-dead-letters":
            await ListDeadLettersAsync(command, services.GetRequiredService<IOutboxDeadLetterReplayService>());
            break;
        case "show-dead-letter":
            await ShowDeadLetterAsync(command, services.GetRequiredService<IOutboxDeadLetterReplayService>());
            break;
        case "list-outbox-replays":
            await ListOutboxReplaysAsync(command, services.GetRequiredService<IOutboxDeadLetterReplayService>());
            break;
        default:
            throw new InvalidOperationException($"Unknown command '{command.Name}'.");
    }
}

static async Task ReplayOutboxAsync(
    InitializerCommand command,
    IOutboxDeadLetterReplayService replayService) {
    (string outboxName, Guid messageId) = ParseOutboxTarget(command, "replay-outbox");

    if (string.IsNullOrWhiteSpace(command.RequestedBy) || string.IsNullOrWhiteSpace(command.Reason)) {
        throw new InvalidOperationException("replay-outbox requires --requested-by and --reason.");
    }

    OutboxDeadLetterMessageModel message = await replayService
        .GetDeadLetterAsync(outboxName, messageId)
        ?? throw new InvalidOperationException("Dead-lettered outbox message was not found.");
    PrintDeadLetter(message);
    if (command.DryRun) {
        Console.WriteLine("Dry run only. No state was changed.");
        return;
    }
    if (!command.Force) {
        throw new InvalidOperationException("replay-outbox requires --force after inspecting the message or using --dry-run.");
    }
    if (!command.ExpectedAttemptCount.HasValue) {
        throw new InvalidOperationException("replay-outbox requires --expected-attempt-count from the inspected message.");
    }

    OutboxReplayAuditModel audit = await replayService.ReplayAsync(
        outboxName,
        messageId,
        command.RequestedBy,
        command.Reason,
        command.ExpectedAttemptCount.Value);
    Console.WriteLine($"Replayed {audit.OutboxName} outbox message {audit.MessageId}. Audit id: {audit.Id}.");
}

static async Task ListDeadLettersAsync(
    InitializerCommand command,
    IOutboxDeadLetterReplayService replayService) {
    IReadOnlyList<OutboxDeadLetterMessageModel> messages = await replayService
        .ListDeadLettersAsync(command.TargetMigration, command.Limit);
    foreach (OutboxDeadLetterMessageModel message in messages) {
        PrintDeadLetter(message);
    }
    Console.WriteLine(string.Create(CultureInfo.InvariantCulture, $"Dead-letter messages: {messages.Count}."));
}

static async Task ShowDeadLetterAsync(
    InitializerCommand command,
    IOutboxDeadLetterReplayService replayService) {
    (string outboxName, Guid messageId) = ParseOutboxTarget(command, "show-dead-letter");
    OutboxDeadLetterMessageModel? message = await replayService
        .GetDeadLetterAsync(outboxName, messageId);
    if (message is null) {
        throw new InvalidOperationException("Dead-lettered outbox message was not found.");
    }
    PrintDeadLetter(message);
}

static async Task ListOutboxReplaysAsync(
    InitializerCommand command,
    IOutboxDeadLetterReplayService replayService) {
    string[] parts = command.TargetMigration?.Split(':', 2) ?? [];
    string? outboxName = parts.Length > 0 ? parts[0] : null;
    Guid? messageId = parts.Length == 2 && Guid.TryParse(parts[1], out Guid parsedMessageId)
        ? parsedMessageId
        : null;
    IReadOnlyList<OutboxReplayAuditModel> audits = await replayService
        .ListReplayHistoryAsync(outboxName, messageId, command.Limit);
    foreach (OutboxReplayAuditModel audit in audits) {
        Console.WriteLine(
            string.Create(
                CultureInfo.InvariantCulture,
                $"{audit.RequestedOnUtc:O} {audit.OutboxName}:{audit.MessageId} attempts={audit.PreviousAttemptCount} by={audit.RequestedBy} reason={audit.Reason}"));
    }
    Console.WriteLine(string.Create(CultureInfo.InvariantCulture, $"Replay audit records: {audits.Count}."));
}

static (string OutboxName, Guid MessageId) ParseOutboxTarget(InitializerCommand command, string commandName) {
    string[] targetParts = command.TargetMigration?.Split(':', 2) ?? [];
    if (targetParts.Length != 2 || !Guid.TryParse(targetParts[1], out Guid messageId)) {
        throw new InvalidOperationException(
                $"{commandName} requires target '<email|image_object_deletion|notification_web_push>:<message-id>'.");
    }
    return (targetParts[0], messageId);
}

static void PrintDeadLetter(OutboxDeadLetterMessageModel message) {
    Console.WriteLine(
        string.Create(
            CultureInfo.InvariantCulture,
            $"{message.DeadLetteredOnUtc:O} {message.OutboxName}:{message.MessageId} attempts={message.AttemptCount} summary={message.Summary}"));
    Console.WriteLine($"  error: {message.LastError ?? "<none>"}");
}

static async Task ListMigrationsAsync(FoodDiaryDbContext dbContext) {
    IMigrationsAssembly migrationsAssembly = dbContext.Database.GetInfrastructure().GetRequiredService<IMigrationsAssembly>();
    IEnumerable<string> allMigrations = migrationsAssembly.Migrations.Keys;
    var appliedMigrations = new HashSet<string>(await dbContext.Database.GetAppliedMigrationsAsync(), StringComparer.OrdinalIgnoreCase);

    foreach (string migration in allMigrations) {
        string state = appliedMigrations.Contains(migration) ? "applied" : "pending";
        Console.WriteLine($"{state,-8} {migration}");
    }
}

static async Task PrintStatusAsync(FoodDiaryDbContext dbContext) {
    bool canConnect = await dbContext.Database.CanConnectAsync();
    string[] appliedMigrations = [.. await dbContext.Database.GetAppliedMigrationsAsync()];
    string[] pendingMigrations = [.. await dbContext.Database.GetPendingMigrationsAsync()];

    Console.WriteLine($"Can connect:       {canConnect}");
    Console.WriteLine($"Applied count:     {appliedMigrations.Length}");
    Console.WriteLine($"Pending count:     {pendingMigrations.Length}");
    Console.WriteLine($"Current migration: {appliedMigrations.LastOrDefault() ?? "<none>"}");

    if (pendingMigrations.Length > 0) {
        Console.WriteLine("Pending migrations:");
        foreach (string migration in pendingMigrations) {
            Console.WriteLine($"  {migration}");
        }
    }
}

static async Task UpdateDatabaseAsync(FoodDiaryDbContext dbContext, string? targetMigration) {
    IMigrator migrator = dbContext.Database.GetInfrastructure().GetRequiredService<IMigrator>();
    string destination = string.IsNullOrWhiteSpace(targetMigration) ? "<latest>" : targetMigration;

    Console.WriteLine($"Updating database to {destination}...");
    await migrator.MigrateAsync(targetMigration);
    Console.WriteLine("Database update completed.");
}

static async Task RollbackDatabaseAsync(FoodDiaryDbContext dbContext, string? targetMigration) {
    if (string.IsNullOrWhiteSpace(targetMigration)) {
        throw new InvalidOperationException("Rollback requires a target migration or 0.");
    }

    IMigrator migrator = dbContext.Database.GetInfrastructure().GetRequiredService<IMigrator>();

    Console.WriteLine($"Rolling database back to {targetMigration}...");
    await migrator.MigrateAsync(targetMigration);
    Console.WriteLine("Database rollback completed.");
}

static async Task RollbackLastMigrationAsync(FoodDiaryDbContext dbContext) {
    string[] appliedMigrations = [.. await dbContext.Database.GetAppliedMigrationsAsync()];
    if (appliedMigrations.Length == 0) {
        Console.WriteLine("Database has no applied migrations.");
        return;
    }

    string targetMigration = appliedMigrations.Length == 1 ? "0" : appliedMigrations[^2];
    await RollbackDatabaseAsync(dbContext, targetMigration);
}

static void PrintUsage() {
    Console.WriteLine("""
Usage:
  dotnet run --project FoodDiary.Initializer -- <command> [target] [--connection-string "<value>"] [--force]

Commands:
  list                    List all migrations with applied/pending state
  status                  Show current migration status
  update [target]         Apply migrations up to target or latest when omitted
  rollback-last           Roll database back by one migration
  rollback <target|0>     Roll database back to a specific migration or 0
  seed-usda <csv-dir>     Import USDA SR Legacy data from CSV files (--force to re-seed)
  import-usda-catalog <manifest.json> [--dry-run]
                         Import curated public products from the local USDA reference tables
  list-dead-letters [outbox] [--limit <1-200>]
                          List dead-lettered messages across all or one outbox
  show-dead-letter <outbox>:<message-id>
                          Inspect one dead-lettered message before replay
  replay-outbox <outbox>:<message-id> --requested-by <operator> --reason <reason> --expected-attempt-count <count> [--dry-run | --force]
                          Preview or replay one non-email dead letter with race protection and audit
                          Email payloads are scrubbed and must be regenerated from the originating workflow
  list-outbox-replays [outbox[:message-id]] [--limit <1-200>]
                          List immutable replay audit history

Examples:
  dotnet run --project FoodDiary.Initializer -- status
  dotnet run --project FoodDiary.Initializer -- update
  dotnet run --project FoodDiary.Initializer -- rollback-last
  dotnet run --project FoodDiary.Initializer -- rollback 20260209005246_AddShoppingLists
  dotnet run --project FoodDiary.Initializer -- update --connection-string "Host=..."
  dotnet run --project FoodDiary.Initializer -- seed-usda ./usda-data
  dotnet run --project FoodDiary.Initializer -- seed-usda ./usda-data --force
""");
}

[ExcludeFromCodeCoverage]
public partial class Program {
    internal static void ConfigureConfiguration(
        HostApplicationBuilder builder,
        InitializerCommand command,
        string workingDirectory,
        string? taskConfiguration) {
        string webApiSettingsPath = Path.Combine(workingDirectory, "FoodDiary.Web.Api");
        if (Directory.Exists(webApiSettingsPath)) {
            builder.Configuration
                .AddJsonFile(Path.Combine(webApiSettingsPath, "appsettings.json"), optional: true, reloadOnChange: false)
                .AddJsonFile(
                    Path.Combine(webApiSettingsPath, $"appsettings.{builder.Environment.EnvironmentName}.json"),
                    optional: true,
                    reloadOnChange: false);
        }

        if (!string.IsNullOrWhiteSpace(taskConfiguration)) {
            if (!builder.Environment.IsDevelopment() || !Path.IsPathFullyQualified(taskConfiguration) || !File.Exists(taskConfiguration)) {
                throw new InvalidOperationException("Task initialization requires Development and an existing absolute task configuration.");
            }
            builder.Configuration.Sources.Clear();
            builder.Configuration.AddJsonFile(taskConfiguration, optional: false, reloadOnChange: false);
        } else {
            if (builder.Environment.IsDevelopment()) {
                builder.Configuration.AddUserSecrets<Program>();
            }

            // Repository settings are fallbacks; deployment environment values select the target database.
            builder.Configuration.AddEnvironmentVariables().AddEnvironmentVariables("FOODDIARY_");
        }

        if (!string.IsNullOrWhiteSpace(command.ConnectionString)) {
            builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ConnectionStrings:DefaultConnection"] = command.ConnectionString,
            });
        }
    }

    internal static void ConfigureServices(IServiceCollection services, IConfiguration configuration, InitializerCommand command) {
        services.AddApplicationRuntime();
        services.AddInfrastructure(configuration).AddOutboxProcessing(configuration).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement().AddSharedAuthentication(configuration).AddIdentityEmailOptions(configuration);
        services.AddDietologistModule();
        services.AddDistributedMemoryCache();
        if (command.Name.Equals("update", StringComparison.Ordinal) && string.IsNullOrWhiteSpace(command.TargetMigration)) {
            services.AddAdminModule();
            services.AddAiModule();
            services.AddBodyMetricsModule();
            services.AddCyclesModule();
            services.AddDashboardModule();
            services.AddHydrationModule();
            services.AddExercisesModule();
            services.AddFastingModule();
            services.AddFeatureRolloutsModule();
            services.AddFavoritesModule();
            services.AddAiPromptTemplatesModule();
            services.AddEmailTemplatesModule();
            services.AddIdentityModule();
            services.AddImagesModule();
            services.AddImagesInfrastructure();
            services.AddLessonsModule();
            services.AddStatisticsModule();
            services.AddMealsModule();
            services.AddMealPlanningModule();
            services.AddRecipeCommunityModule();
            services.AddTdeeModule();
            services.AddWearablesModule();
            services.AddWeeklyGoalsModule();
            services.AddUsdaModule();
            services.AddWeeklyCheckInModule();
            services.AddDailyAdvicesModule();
            services.AddContentReportsModule();
            services.AddGamificationModule();
            services.AddExportModule();
            services.AddNotificationsModule().AddNotificationsPersistence();
            services.AddOpenFoodFactsModule();
            services.AddProductsModule();
            services.AddRecipesModule();
            services.AddRecentItemsModule();
            services.AddUsersModule().AddReadModelComposition();
            services.AddBillingModule();
            services.AddMarketingModule();
            services.AddExportInfrastructure().AddIdentityPersistence().AddIdentityAuthenticationInfrastructure();
            services.AddScoped<IEmailVerificationNotifier, NoOpEmailVerificationNotifier>();
            services.AddScoped<INotificationPusher, NoOpNotificationPusher>();
        } else if (command.Name is "import-usda-catalog") {
            services.AddUsdaModule().AddUsersPersistence().AddProductsPersistence().AddReadModelComposition();
            services.AddScoped<UsdaCatalogProductImporter>();
            services.AddScoped<UsdaCatalogImport>();
        } else if (command.Name is "replay-outbox" or "list-dead-letters" or "show-dead-letter" or "list-outbox-replays") {
            services.AddGamificationModule();
            services.AddImagesInfrastructure();
            services.AddNotificationsPersistence();
        }
    }
}
