using FoodDiary.Modules.Ai.Contracts.Commands.GenerateWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Queries.GetWeeklyReportVersion;
using FoodDiary.Modules.Ai.Contracts.Queries.WasWeeklyReportReleased;
using FoodDiary.Modules.Ai.Contracts.Commands.PrepareWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.RenewWeeklyReportLease;
using System.Diagnostics.Metrics;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;
using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;
using FoodDiary.Modules.Recipes.Infrastructure.Moderation;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using OpenTelemetry;
using OpenTelemetry.Metrics;
using OpenTelemetry.Trace;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class DependencyInjectionTests {
    [Fact]
    public async Task JobManagerProductionRegistrations_CanResolveRecurringJobs() {
        IConfiguration configuration = CreateConfiguration();
        IServiceCollection services = CreateProductionServices(configuration);

        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions {
            ValidateOnBuild = true,
            ValidateScopes = true,
        });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();

        Type[] jobs = [.. typeof(UserCleanupJob).Assembly.GetTypes().Where(type =>
            type.IsClass && !type.IsAbstract && string.Equals(type.Namespace, typeof(UserCleanupJob).Namespace, StringComparison.Ordinal) &&
            type.Name.EndsWith("Job", StringComparison.Ordinal))];
        Assert.NotEmpty(jobs);
        Assert.All(jobs, job => Assert.NotNull(scope.ServiceProvider.GetRequiredService(job)));
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<JobManagerHealth>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IWeeklyMicronutrientReader>());
        await scope.ServiceProvider.GetRequiredService<WeeklyNutritionAnalysisSchedulerJob>().Execute();
        await scope.ServiceProvider.GetRequiredService<WeeklyNutritionAnalysisProcessingJob>().Execute();
        await scope.ServiceProvider.GetRequiredService<WeeklyNutritionAnalysisNotificationJob>().Execute();
        // An unregistered IEnumerable resolves to an empty list and would silently allow purge.
        IUserPurgeGuard[] guards = [.. scope.ServiceProvider.GetServices<IUserPurgeGuard>()];
        Assert.Single(guards, guard =>
            string.Equals(guard.GetType().FullName, "FoodDiary.Modules.Billing.Application.Services.BillingUserPurgeGuard", StringComparison.Ordinal));
        Assert.Single(guards, guard =>
            string.Equals(guard.GetType().FullName, "FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence.FeatureTesterPurgeGuard", StringComparison.Ordinal));
        Assert.IsNotAssignableFrom<IUserNotificationProfileService>(
            scope.ServiceProvider.GetRequiredService<IUserNotificationProfileReadService>());
        Assert.Contains(services, registration => registration.ServiceType == typeof(IHostedService) && registration.ImplementationType == typeof(RecipeModerationWorker));
        Assert.Contains(services, registration => registration.ServiceType == typeof(IHostedService) && registration.ImplementationType == typeof(FoodRecognitionWorker));
        _ = scope.ServiceProvider.GetRequiredService<IRecipeModerationProcessor>();
        ResolveDeferredDependencies(scope.ServiceProvider);
    }

    [Fact]
    public async Task DeferredResolution_DetectsMissingHandlerEvenWhenJobItselfResolves() {
        IServiceCollection services = CreateProductionServices(CreateConfiguration());
        services.RemoveAll<IRequestHandler<CleanupAdminMcpDraftsCommand, int>>();
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions {
            ValidateOnBuild = true,
            ValidateScopes = true,
        });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();

        Assert.NotNull(scope.ServiceProvider.GetRequiredService<AdminMcpDraftCleanupJob>());
        InvalidOperationException error = Assert.Throws<InvalidOperationException>(() => ResolveDeferredDependencies(scope.ServiceProvider));
        Assert.Contains(nameof(CleanupAdminMcpDraftsCommand), error.Message, StringComparison.Ordinal);
    }

    private static void ResolveDeferredDependencies(IServiceProvider services) {
        // Discover requests in the compiled host, independently of what DI happened to register.
        Assembly host = typeof(UserCleanupJob).Assembly;
        using FileStream file = File.OpenRead(host.Location);
        using var image = new PEReader(file);
        MetadataReader metadata = image.GetMetadataReader();
        Type[] requests = [.. metadata.TypeReferences
            .Where(handle => metadata.GetString(metadata.GetTypeReference(handle).Namespace)
                .StartsWith("FoodDiary.Modules.", StringComparison.Ordinal))
            .Select(handle => host.ManifestModule.ResolveType(MetadataTokens.GetToken(handle)))
            .Where(type => !type.IsAbstract && type.IsClass && type.GetInterfaces().Any(IsRequest))];
        Assert.Contains(typeof(CleanupAdminMcpDraftsCommand), requests);
        // These requests are dispatched inside the weekly modules, outside the compiled host.
        Type[] weekly = [
            typeof(GetWeeklyReportVersionQuery), typeof(GenerateWeeklyReportCommand), typeof(WasWeeklyReportReleasedQuery),
            typeof(PrepareWeeklyReportCommand), typeof(RenewWeeklyReportLeaseCommand),
        ];
        foreach (Type request in requests.Union(weekly)) {
            Type response = request.GetInterfaces().Single(IsRequest).GenericTypeArguments[0];
            Type handler = typeof(IRequestHandler<,>).MakeGenericType(request, response);
            if (services.GetServices(handler).Count() != 1) {
                throw new InvalidOperationException($"Expected exactly one handler for {request.FullName}.");
            }
        }

        static bool IsRequest(Type type) => type.IsGenericType && type.GetGenericTypeDefinition() == typeof(IRequest<>);
    }

    [Fact]
    public void EnabledRenewal_RejectsUnsupportedRecurringProvider() {
        IConfiguration configuration = CreateConfiguration();
        configuration["BillingRenewal:Provider"] = "Unsupported";
        using ServiceProvider provider = CreateProductionServices(configuration).BuildServiceProvider();
        Assert.Throws<OptionsValidationException>(() => provider.GetRequiredService<IOptions<BillingRenewalOptions>>().Value);
    }

    [Fact]
    public void JobManagerProductionOptions_AreValidAtStartup() {
        IConfiguration configuration = CreateConfiguration();
        IServiceCollection services = CreateProductionServices(configuration);

        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions {
            ValidateScopes = true,
        });

        Assert.Multiple(
            () => Assert.NotNull(provider.GetRequiredService<IOptions<ImageCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<UserCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<UserLoginEventCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<UserSessionCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<MarketingAttributionCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<FastingTelemetryCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<NotificationCleanupOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<BillingRenewalOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<FastingNotificationOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<ImageObjectDeletionOutboxOptions>>().Value),
            () => Assert.NotNull(provider.GetRequiredService<IOptions<NotificationWebPushOutboxOptions>>().Value));
    }

    [Fact]
    public void JobManagerProductionRegistrations_ConfigureMetricsExporter() {
        IConfiguration configuration = CreateConfiguration();
        IServiceCollection services = CreateProductionServices(configuration);

        using ServiceProvider provider = services.BuildServiceProvider();

        Assert.Multiple(
            () => Assert.NotNull(provider.GetRequiredService<MeterProvider>()),
            () => Assert.NotNull(provider.GetRequiredService<TracerProvider>()));
    }

    [Fact]
    public void AddJobManagerOpenTelemetry_WithoutEndpoint_ReturnsServicesWithoutTelemetryRegistration() {
        var services = new ServiceCollection();
        IConfiguration configuration = new ConfigurationBuilder().Build();

        IServiceCollection result = services.AddJobManagerOpenTelemetry(configuration);

        Assert.Same(services, result);
        Assert.Empty(services);
    }

    [Fact]
    public void AddJobManagerOpenTelemetry_WithInvalidEndpoint_Throws() {
        IConfiguration configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase) {
                ["OpenTelemetry:Otlp:Endpoint"] = "not-an-absolute-uri",
            })
            .Build();

        InvalidOperationException exception = Assert.Throws<InvalidOperationException>(() =>
            new ServiceCollection().AddJobManagerOpenTelemetry(configuration));

        Assert.Contains("valid absolute URI", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("FoodDiary.Integrations", "fooddiary.ai.http.attempts")]
    [InlineData("FoodDiary.Application.Ai", "fooddiary.ai.quota_rejections")]
    public void AddJobManagerOpenTelemetry_ExportsIntegrationsMetrics(string meterName, string metricName) {
        IConfiguration configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase) {
                ["OpenTelemetry:Otlp:Endpoint"] = "http://localhost:4317",
            })
            .Build();
        var services = new ServiceCollection();
        var exporter = new RecordingMetricExporter(metricName);

        services.AddJobManagerOpenTelemetry(configuration);
        var reader = new PeriodicExportingMetricReader(exporter, Timeout.Infinite, 1_000);
        services.AddOpenTelemetry().WithMetrics(metrics => metrics.AddReader(reader));

        using ServiceProvider provider = services.BuildServiceProvider();
        using MeterProvider meterProvider = provider.GetRequiredService<MeterProvider>();
        using var meter = new Meter(meterName);
        meter.CreateCounter<long>(metricName).Add(1);

        // Collect only the test reader. A slow OTLP exporter must not consume its timeout.
        Assert.True(reader.Collect(5_000));
        Assert.True(exporter.SawExpectedMetric);
    }

    private static IServiceCollection CreateProductionServices(IConfiguration configuration) {
        HostApplicationBuilder builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
        builder.Configuration.AddConfiguration(configuration);
        Program.ConfigureServices(builder);
        return builder.Services;
    }

    private static IConfiguration CreateConfiguration() {
        var values = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase) {
            ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=fooddiary_test;Username=test;Password=test",
            ["OpenTelemetry:Otlp:Endpoint"] = "http://localhost:4317",
            ["Jwt:SecretKey"] = "test-secret-key-for-di-validation-32",
            ["Jwt:Issuer"] = "FoodDiary.Tests",
            ["Jwt:Audience"] = "FoodDiary.Tests",
            ["Jwt:ExpirationMinutes"] = "60",
            ["Jwt:RefreshTokenExpirationDays"] = "30",
            ["Jwt:RememberMeRefreshTokenExpirationDays"] = "90",
            ["Email:FrontendBaseUrl"] = "https://example.test",
            ["MailRelayClient:BaseUrl"] = "https://relay.example.test",
            ["Email:VerificationPath"] = "/verify-email",
            ["Email:PasswordResetPath"] = "/reset-password",
            ["S3:AccessKeyId"] = "test-access-key",
            ["S3:SecretAccessKey"] = "test-secret-key",
            ["S3:Region"] = "us-east-1",
            ["S3:Bucket"] = "fooddiary-test",
            ["S3:StagingBucket"] = "fooddiary-test-staging",
            ["S3:ServiceUrl"] = "http://localhost:9000",
            ["S3:AllowInsecureHttp"] = "true",
            ["S3:AllowPublicImageAccess"] = "true",
            ["S3:MaxUploadSizeBytes"] = "1048576",
            ["Billing:Provider"] = "Stripe",
            ["WebPush:Enabled"] = "false",
            ["ImageCleanup:OlderThanHours"] = "12",
            ["ImageCleanup:BatchSize"] = "10",
            ["ImageCleanup:Cron"] = "0 * * * *",
            ["UserCleanup:RetentionDays"] = "30",
            ["UserCleanup:BatchSize"] = "25",
            ["UserCleanup:Cron"] = "0 3 * * *",
            ["UserLoginEventCleanup:Enabled"] = "true",
            ["UserLoginEventCleanup:RetentionDays"] = "180",
            ["UserLoginEventCleanup:BatchSize"] = "500",
            ["UserLoginEventCleanup:Cron"] = "0 3 * * *",
            ["MarketingAttributionCleanup:Enabled"] = "true",
            ["MarketingAttributionCleanup:RetentionDays"] = "365",
            ["MarketingAttributionCleanup:BatchSize"] = "500",
            ["MarketingAttributionCleanup:Cron"] = "30 3 * * *",
            ["FastingTelemetryCleanup:Enabled"] = "true",
            ["FastingTelemetryCleanup:RetentionDays"] = "90",
            ["FastingTelemetryCleanup:BatchSize"] = "500",
            ["FastingTelemetryCleanup:Cron"] = "45 3 * * *",
            ["NotificationCleanup:TransientTypes:0"] = "FastingCheckInReminder",
            ["NotificationCleanup:TransientReadRetentionDays"] = "14",
            ["NotificationCleanup:TransientUnreadRetentionDays"] = "30",
            ["NotificationCleanup:StandardReadRetentionDays"] = "60",
            ["NotificationCleanup:StandardUnreadRetentionDays"] = "90",
            ["NotificationCleanup:BatchSize"] = "100",
            ["NotificationCleanup:Cron"] = "0 4 * * *",
            ["BillingRenewal:Enabled"] = "true",
            ["BillingRenewal:Provider"] = "YooKassa",
            ["BillingRenewal:BatchSize"] = "50",
            ["BillingRenewal:Cron"] = "15 * * * *",
            ["FastingNotifications:Enabled"] = "true",
            ["FastingNotifications:Cron"] = "* * * * *",
            ["ImageObjectDeletionOutbox:Enabled"] = "true",
            ["ImageObjectDeletionOutbox:BatchSize"] = "25",
            ["ImageObjectDeletionOutbox:Cron"] = "* * * * *",
            ["NotificationWebPushOutbox:Enabled"] = "true",
            ["NotificationWebPushOutbox:BatchSize"] = "50",
            ["NotificationWebPushOutbox:Cron"] = "* * * * *",
        };

        return new ConfigurationBuilder()
            .AddInMemoryCollection(values)
            .Build();
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingMetricExporter(string expectedMetricName) : BaseExporter<Metric> {
        private int _sawExpectedMetric;

        public bool SawExpectedMetric => Volatile.Read(ref _sawExpectedMetric) == 1;

        public override ExportResult Export(in Batch<Metric> batch) {
            foreach (Metric metric in batch) {
                if (string.Equals(metric.Name, expectedMetricName, StringComparison.Ordinal)) {
                    Interlocked.Exchange(ref _sawExpectedMetric, 1);
                }
            }

            return ExportResult.Success;
        }
    }
}
