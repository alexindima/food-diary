using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task BillingRenewalJob_WhenDisabled_RecordsDisabledWithoutService() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "billing.renewal",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new BillingRenewalJob(
            null!,
            Options.Create(new BillingRenewalOptions { Enabled = false }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<BillingRenewalJob>.Instance);

        await job.Execute();

        Assert.Equal(1, executionCount);
        Assert.Equal("disabled", outcome);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(0, tracker.GetSnapshot("billing.renewal")?.ConsecutiveFailures);
        Assert.Null(tracker.GetSnapshot("billing.renewal")?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task BillingRenewalJob_WhenProviderHasNoGateway_RecordsFailureAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "billing.renewal",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        await using ServiceProvider provider = CreateRenewalProvider(CreateRenewDueSubscriptionsCommandHandlerWithoutGateways(now));
        var job = new BillingRenewalJob(
            provider.GetRequiredService<ISender>(),
            Options.Create(new BillingRenewalOptions {
                Enabled = true,
                Provider = "MissingProvider",
                BatchSize = 10,
            }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<BillingRenewalJob>.Instance);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute());

        Assert.Equal(1, executionCount);
        Assert.Equal("failure", outcome);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(1, tracker.GetSnapshot("billing.renewal")?.ConsecutiveFailures);
        Assert.Null(tracker.GetSnapshot("billing.renewal")?.LastSucceededAtUtc);
    }

    [Theory]
    [InlineData(1, 2, "partial")]
    [InlineData(0, 3, "failure")]
    public async Task BillingRenewalJob_FailedItemsDoNotAdvanceLastSuccess(int renewed, int failed, string expectedOutcome) {
        const string name = "billing.renewal";
        long? processed = null;
        long? failures = null;
        string? outcome = null;
        using MeterListener listener = CreateJobManagerListener(
            name,
            (_, tags) => outcome = GetTagValue(tags, "fooddiary.job.outcome"),
            onDeletedItems: null,
            onProcessedItems: (value, _) => processed = value,
            onFailedItems: (value, _) => failures = value);
        var previous = new DateTime(2026, 2, 22, 12, 0, 0, DateTimeKind.Utc);
        using var tracker = new JobExecutionStateTracker();
        tracker.RecordSuccess(name, previous);
        await using ServiceProvider provider = CreateRenewalProvider(
            new RenewalRequestCapture(new BillingRenewalRunResult(renewed + failed, renewed, failed)));
        var job = new BillingRenewalJob(provider.GetRequiredService<ISender>(),
            Options.Create(new BillingRenewalOptions { Enabled = true }),
            new JobExecutionObserver(new FixedDateTimeProvider(previous.AddHours(1)), tracker),
            NullLogger<BillingRenewalJob>.Instance);
        await job.Execute();
        Assert.Multiple(
            () => Assert.Equal(expectedOutcome, outcome),
            () => Assert.Equal(renewed, processed),
            () => Assert.Equal(failed, failures),
            () => Assert.Equal(1, tracker.GetSnapshot(name)?.ConsecutiveFailures),
            () => Assert.Equal(previous, tracker.GetSnapshot(name)?.LastSucceededAtUtc));
    }

    [Fact]
    public async Task BillingRenewalJob_WhenRenewalsAreProcessed_RecordsSuccessMetric() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "billing.renewal",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var user = User.Create("renewal-job@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.YooKassa,
            "customer_renewal_job",
            "pay_initial",
            "pm_initial",
            "active",
            now.AddMonths(-1),
            now.AddMinutes(-1),
            "evt_initial",
            now.AddMonths(-1));
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var tracker = new JobExecutionStateTracker();
        var service = new RenewDueSubscriptionsCommandHandler(
            subscriptionRepository,
            paymentRepository,
            userRepository,
            new NoOpBillingTransactionRunner(),
            [
                new FakeRecurringBillingGateway(
                    BillingProviderNames.YooKassa,
                    new BillingRecurringPaymentModel(
                        "pay_renewal_job",
                        "pm_renewal_job",
                        "price_monthly",
                        "monthly",
                        "active",
                        now,
                        now.AddMonths(1),
                        "evt_renewal_job",
                        7.99m,
                        "USD",
                        "{\"renewal\":true}")),
            ],
            new BillingAccessService(userRepository, subscriptionRepository, new FixedDateTimeProvider(now)),
            new FixedDateTimeProvider(now));
        await using ServiceProvider provider = CreateRenewalProvider(service);
        var job = new BillingRenewalJob(
            provider.GetRequiredService<ISender>(),
            Options.Create(new BillingRenewalOptions {
                Enabled = true,
                Provider = BillingProviderNames.YooKassa,
                BatchSize = 10,
            }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<BillingRenewalJob>.Instance);

        await job.Execute();

        Assert.Equal(1, executionCount);
        Assert.Equal("success", outcome);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(0, tracker.GetSnapshot("billing.renewal")?.ConsecutiveFailures);
        Assert.Equal(now, tracker.GetSnapshot("billing.renewal")?.LastSucceededAtUtc);
        Assert.Equal("pay_renewal_job", subscription.ExternalSubscriptionId);
        Assert.Single(paymentRepository.Payments);
    }

    [Fact]
    public async Task BillingRenewalJob_WhenServiceThrows_RecordsFailureMetric_AndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "billing.renewal",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new BillingRenewalJob(
            null!,
            Options.Create(new BillingRenewalOptions {
                Enabled = true,
                Provider = "YooKassa",
                BatchSize = 10,
            }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<BillingRenewalJob>.Instance);

        await Assert.ThrowsAsync<NullReferenceException>(() => job.Execute());

        Assert.Equal(1, executionCount);
        Assert.Equal("failure", outcome);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(1, tracker.GetSnapshot("billing.renewal")?.ConsecutiveFailures);
        Assert.Equal(now, tracker.GetSnapshot("billing.renewal")?.LastFailedAtUtc);
    }

    [Fact]
    public async Task BillingRenewalJob_WhenCanceledBeforeWork_RecordsCanceledMetricAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "billing.renewal",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new BillingRenewalJob(
            null!,
            Options.Create(new BillingRenewalOptions {
                Enabled = true,
                Provider = "YooKassa",
                BatchSize = 10,
            }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<BillingRenewalJob>.Instance);
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cts.Token));

        Assert.Equal(1, executionCount);
        Assert.Equal("canceled", outcome);
        Assert.NotNull(duration);
        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("billing.renewal");
        Assert.NotNull(snapshot);
        Assert.Equal(now, snapshot.Value.LastStartedAtUtc);
        Assert.Null(snapshot.Value.LastSucceededAtUtc);
        Assert.Null(snapshot.Value.LastFailedAtUtc);
        Assert.Equal(0, snapshot.Value.ConsecutiveFailures);
    }

    [Fact]
    public async Task BillingRenewalJob_DispatchesProviderBatchAndCancellationThroughMediator() {
        var capture = new RenewalRequestCapture();
        await using ServiceProvider provider = CreateRenewalProvider(capture);
        using var cancellation = new CancellationTokenSource();
        var job = new BillingRenewalJob(provider.GetRequiredService<ISender>(),
            Options.Create(new BillingRenewalOptions { Enabled = true, Provider = BillingProviderNames.YooKassa, BatchSize = 37 }),
            new JobExecutionObserver(TimeProvider.System, new JobExecutionStateTracker()),
            NullLogger<BillingRenewalJob>.Instance);

        await job.Execute(cancellation.Token);

        Assert.Equal(new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 37), capture.Request);
        Assert.Equal(cancellation.Token, capture.CancellationToken);
    }

    private static BillingRenewalJob CreateBillingRenewalJob() =>
        new(
            null!,
            Options.Create(new BillingRenewalOptions()),
            new JobExecutionObserver(new FixedDateTimeProvider(DateTime.UtcNow), new JobExecutionStateTracker()),
            NullLogger<BillingRenewalJob>.Instance);

    [ExcludeFromCodeCoverage]
    private sealed class RenewalRequestCapture(BillingRenewalRunResult? result = null)
        : IRequestHandler<RenewDueSubscriptionsCommand, BillingRenewalRunResult> {
        public RenewDueSubscriptionsCommand? Request { get; private set; }
        public CancellationToken CancellationToken { get; private set; }

        public Task<BillingRenewalRunResult> Handle(RenewDueSubscriptionsCommand request, CancellationToken cancellationToken) {
            Request = request;
            CancellationToken = cancellationToken;
            return Task.FromResult(result ?? new BillingRenewalRunResult(0, 0, 0));
        }
    }

    private static ServiceProvider CreateRenewalProvider(IRequestHandler<RenewDueSubscriptionsCommand, BillingRenewalRunResult> handler) =>
        new ServiceCollection()
            .AddFoodDiaryMediator(_ => { })
            .AddSingleton<IRequestHandler<RenewDueSubscriptionsCommand, BillingRenewalRunResult>>(handler)
            .BuildServiceProvider();

    private static RenewDueSubscriptionsCommandHandler CreateRenewDueSubscriptionsCommandHandlerWithoutGateways(DateTime utcNow) =>
        new(
            null!,
            null!,
            null!,
            null!,
            Array.Empty<IBillingRecurringProviderGateway>(),
            null!,
            new FixedDateTimeProvider(utcNow));
}
