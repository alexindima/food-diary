using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.MailRelay.Application.Abstractions;
using FoodDiary.MailRelay.Application.Emails.Models;
using FoodDiary.MailRelay.Application.Emails.Services;
using FoodDiary.MailRelay.Application.Queue.Models;
using FoodDiary.MailRelay.Domain.DeliveryEvents;
using FoodDiary.MailRelay.Domain.Emails;
using FoodDiary.MailRelay.Infrastructure.Options;
using FoodDiary.MailRelay.Infrastructure.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;
using RabbitMQ.Client.Exceptions;
using System.Reflection;
using System.Text;

namespace FoodDiary.MailRelay.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class MailRelayHostedServiceTests {
    [Fact]
    public async Task OutboxPublisher_WhenBackendIsNotRabbitMq_ReturnsWithoutPollingStore() {
        var store = new RecordingQueueStore();
        using var service = new MailRelayOutboxPublisherHostedService(
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            MsOptions.Create(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            NullLogger<MailRelayOutboxPublisherHostedService>.Instance);

        await service.StartAsync(CancellationToken.None);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(0, store.OutboxClaimCount);
    }

    [Fact]
    public async Task OutboxPublisher_WhenClaimThrows_LogsAndContinuesUntilStopped() {
        var store = new RecordingQueueStore {
            ClaimOutboxException = new InvalidOperationException("claim failed"),
        };
        var logger = new RecordingLogger<MailRelayOutboxPublisherHostedService>();
        using var service = new MailRelayOutboxPublisherHostedService(
            CreateBroker(CreateRabbitOptions()),
            MsOptions.Create(CreateRabbitOptions()),
            store,
            logger);

        await RunUntilRetryAsync(service, logger.SecondFailure);

        Assert.True(store.OutboxClaimCount >= 2);
        Assert.Contains(logger.Failures, entry =>
            entry.Level == LogLevel.Error && ReferenceEquals(entry.Exception, store.ClaimOutboxException));
    }

    [Fact]
    public async Task OutboxPublisher_WhenStoppingTokenIsCanceled_BreaksLoop() {
        using var cancellation = new CancellationTokenSource();
        var store = new RecordingQueueStore { CancelOnClaim = cancellation };
        var logger = new RecordingLogger<MailRelayOutboxPublisherHostedService>();
        using var service = new MailRelayOutboxPublisherHostedService(
            CreateBroker(CreateRabbitOptions()),
            MsOptions.Create(CreateRabbitOptions()),
            store,
            logger);

        await service.StartAsync(cancellation.Token);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(1, store.OutboxClaimCount);
        Assert.Empty(logger.Failures);
    }

    [Fact]
    public async Task OutboxPublisher_WhenPublishFails_MarksOutboxMessageFailed() {
        var store = new RecordingQueueStore {
            OutboxBatch = [new MailRelayOutboxMessage(new MailRelayOutboxId(Guid.NewGuid()), new QueuedEmailId(Guid.NewGuid()), AttemptCount: 2)],
        };
        MailRelayBrokerOptions options = CreateRabbitOptions(port: 1);
        var service = new MailRelayOutboxPublisherHostedService(
            CreateBroker(options),
            MsOptions.Create(options),
            store,
            NullLogger<MailRelayOutboxPublisherHostedService>.Instance);

        await service.StartAsync(CancellationToken.None);
        await store.WaitForOutboxFailureAsync();
        await service.StopAsync(CancellationToken.None);

        Assert.Equal(2, store.FailedOutboxAttemptCount);
        Assert.Contains("Rabbit", store.FailedOutboxError, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task OutboxPublisher_SkipsLostClaimAndKeepsProcessingItsBatch() {
        var expired = new MailRelayOutboxMessage(new MailRelayOutboxId(Guid.NewGuid()), QueuedEmailId.New(), AttemptCount: 3);
        var owned = new MailRelayOutboxMessage(new MailRelayOutboxId(Guid.NewGuid()), QueuedEmailId.New(), AttemptCount: 1);
        var store = new RecordingQueueStore { OutboxBatch = [expired, owned], ExpiredClaim = expired.Id };
        MailRelayBrokerOptions options = CreateRabbitOptions(port: 1);
        using var service = new MailRelayOutboxPublisherHostedService(
            CreateBroker(options), MsOptions.Create(options), store, NullLogger<MailRelayOutboxPublisherHostedService>.Instance);

        await service.StartAsync(CancellationToken.None);
        await store.WaitForOutboxFailureAsync();
        await service.StopAsync(CancellationToken.None);

        Assert.Equal([(expired.Id, expired.AttemptCount), (owned.Id, owned.AttemptCount)], store.OutboxRenewals);
        Assert.Equal(owned.Id, Assert.Single(store.FailedOutboxIds));
    }

    [Fact]
    public async Task QueueProcessor_WhenRabbitMqBackendHasNoPollingFallback_ReturnsWithoutPollingStore() {
        var store = new RecordingQueueStore();
        using var service = new MailRelayQueueProcessorHostedService(
            store,
            CreateProcessor(store),
            MsOptions.Create(new MailRelayBrokerOptions {
                Backend = MailRelayBrokerOptions.RabbitMqBackend,
                EnablePollingFallback = false,
            }),
            MsOptions.Create(new MailRelayQueueOptions { PollIntervalSeconds = 1 }),
            NullLogger<MailRelayQueueProcessorHostedService>.Instance);

        await service.StartAsync(CancellationToken.None);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(0, store.QueueClaimCount);
    }

    [Fact]
    public async Task QueueProcessor_WhenClaimThrows_LogsAndContinuesUntilStopped() {
        var store = new RecordingQueueStore {
            ClaimQueueException = new InvalidOperationException("claim failed"),
        };
        var logger = new RecordingLogger<MailRelayQueueProcessorHostedService>();
        using var service = new MailRelayQueueProcessorHostedService(
            store,
            CreateProcessor(store),
            MsOptions.Create(new MailRelayBrokerOptions {
                Backend = MailRelayBrokerOptions.PostgresPollingBackend,
            }),
            MsOptions.Create(new MailRelayQueueOptions { PollIntervalSeconds = 1 }),
            logger);

        await RunUntilRetryAsync(service, logger.SecondFailure);

        Assert.True(store.QueueClaimCount >= 2);
        Assert.Contains(logger.Failures, entry =>
            entry.Level == LogLevel.Error && ReferenceEquals(entry.Exception, store.ClaimQueueException));
    }

    [Fact]
    public async Task QueueProcessor_WhenStoppingTokenIsCanceled_BreaksLoop() {
        using var cancellation = new CancellationTokenSource();
        var store = new RecordingQueueStore { CancelOnClaim = cancellation };
        var logger = new RecordingLogger<MailRelayQueueProcessorHostedService>();
        using var service = new MailRelayQueueProcessorHostedService(
            store,
            CreateProcessor(store),
            MsOptions.Create(new MailRelayBrokerOptions {
                Backend = MailRelayBrokerOptions.PostgresPollingBackend,
            }),
            MsOptions.Create(new MailRelayQueueOptions { PollIntervalSeconds = 1 }),
            logger);

        await service.StartAsync(cancellation.Token);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(1, store.QueueClaimCount);
        Assert.Empty(logger.Failures);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenBackendIsNotRabbitMq_ReturnsWithoutConnecting() {
        var store = new RecordingQueueStore();
        int attempts = 0;
        using var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance,
            _ => {
                attempts++;
                throw new InvalidOperationException("Unexpected RabbitMQ connection attempt.");
            });

        await service.StartAsync(CancellationToken.None);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(0, attempts);
        Assert.False(store.MessageClaimed);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenRabbitMqIsUnavailable_RetriesUntilStopped() {
        var store = new RecordingQueueStore();
        MailRelayBrokerOptions options = CreateRabbitOptions(port: 1, connectionRetryDelaySeconds: 1);
        var logger = new RecordingLogger<RabbitMqMailRelayConsumerHostedService>();
        using var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(options),
            CreateBroker(options),
            store,
            CreateProcessor(store),
            logger);

        await RunUntilRetryAsync(service, logger.SecondFailure);

        logger.AssertBrokerRetried();
        Assert.True(service.ExecuteTask!.IsCompletedSuccessfully);
        Assert.False(store.MessageClaimed);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenConnectionFactoryThrows_LogsAndStopsWhenRetryIsCanceled() {
        var store = new RecordingQueueStore();
        MailRelayBrokerOptions options = CreateRabbitOptions(connectionRetryDelaySeconds: 5);
        using var cancellationTokenSource = new CancellationTokenSource();
        var logger = new RecordingLogger<RabbitMqMailRelayConsumerHostedService>();
        var failure = new InvalidOperationException("connection failed");
        int attempts = 0;
        using var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(options),
            CreateBroker(options),
            store,
            CreateProcessor(store),
            logger,
            async _ => {
                attempts++;
                await cancellationTokenSource.CancelAsync().ConfigureAwait(false);
                throw failure;
            });

        await service.StartAsync(cancellationTokenSource.Token);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(1, attempts);
        logger.AssertSingleWarning(failure);
        Assert.False(store.MessageClaimed);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenRetryDelayCompletes_RetriesUntilCancellation() {
        var store = new RecordingQueueStore();
        MailRelayBrokerOptions options = CreateRabbitOptions(connectionRetryDelaySeconds: 0);
        using var cancellationTokenSource = new CancellationTokenSource();
        int attempts = 0;
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(options),
            CreateBroker(options),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance,
            async _ => {
                attempts++;
                if (attempts > 1) {
                    await cancellationTokenSource.CancelAsync().ConfigureAwait(false);
                    throw new OperationCanceledException(cancellationTokenSource.Token);
                }

                throw new InvalidOperationException("connection failed");
            });

        await InvokeExecuteAsync(service, cancellationTokenSource.Token);

        Assert.Equal(2, attempts);
    }

    [Fact]
    public async Task RabbitMqBootstrap_WhenRabbitMqIsUnavailable_RetriesUntilStopped() {
        MailRelayBrokerOptions options = CreateRabbitOptions(port: 1, connectionRetryDelaySeconds: 1);
        var logger = new RecordingLogger<RabbitMqMailRelayBootstrapHostedService>();
        using var service = new RabbitMqMailRelayBootstrapHostedService(
            CreateBroker(options),
            MsOptions.Create(options),
            logger);

        await RunUntilRetryAsync(service, logger.SecondFailure);

        logger.AssertBrokerRetried();
        Assert.True(service.ExecuteTask!.IsCompletedSuccessfully);
    }

    [Fact]
    public async Task RabbitMqBootstrap_WhenCancellationAlreadyRequested_DoesNotDeclareTopology() {
        MailRelayBrokerOptions options = CreateRabbitOptions();
        using var cancellationTokenSource = new CancellationTokenSource();
        await cancellationTokenSource.CancelAsync();
        int attempts = 0;
        using var service = new RabbitMqMailRelayBootstrapHostedService(
            CreateBroker(options),
            MsOptions.Create(options),
            NullLogger<RabbitMqMailRelayBootstrapHostedService>.Instance,
            _ => {
                attempts++;
                return Task.CompletedTask;
            });

        await service.StartAsync(cancellationTokenSource.Token);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => service.ExecuteTask!);
        Assert.Equal(0, attempts);
    }

    [Fact]
    public async Task RabbitMqBootstrap_WhenDeclareTopologyThrows_LogsAndStopsWhenRetryIsCanceled() {
        MailRelayBrokerOptions options = CreateRabbitOptions(connectionRetryDelaySeconds: 5);
        using var cancellationTokenSource = new CancellationTokenSource();
        var logger = new RecordingLogger<RabbitMqMailRelayBootstrapHostedService>();
        var failure = new InvalidOperationException("bootstrap failed");
        int attempts = 0;
        using var service = new RabbitMqMailRelayBootstrapHostedService(
            CreateBroker(options),
            MsOptions.Create(options),
            logger,
            async _ => {
                attempts++;
                await cancellationTokenSource.CancelAsync().ConfigureAwait(false);
                throw failure;
            });

        await service.StartAsync(cancellationTokenSource.Token);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(1, attempts);
        logger.AssertSingleWarning(failure);
    }

    [Fact]
    public async Task RabbitMqBootstrap_WhenRetryDelayCompletes_RetriesUntilCancellation() {
        MailRelayBrokerOptions options = CreateRabbitOptions(connectionRetryDelaySeconds: 0);
        using var cancellationTokenSource = new CancellationTokenSource();
        int attempts = 0;
        var service = new RabbitMqMailRelayBootstrapHostedService(
            CreateBroker(options),
            MsOptions.Create(options),
            NullLogger<RabbitMqMailRelayBootstrapHostedService>.Instance,
            async _ => {
                attempts++;
                if (attempts > 1) {
                    await cancellationTokenSource.CancelAsync().ConfigureAwait(false);
                    throw new OperationCanceledException(cancellationTokenSource.Token);
                }

                throw new InvalidOperationException("bootstrap failed");
            });

        await service.StartAsync(cancellationTokenSource.Token);
        await service.ExecuteTask!.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.Equal(2, attempts);
    }

    [Fact]
    public async Task Host_WhenRabbitMqBootstrapCannotConnect_StartsFollowingServicesAndSignalsReady() {
        var attempted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var followingService = new RecordingHostedService();
        MailRelayBrokerOptions options = CreateRabbitOptions();
        using IHost host = new HostBuilder()
            .ConfigureServices(services => {
                services.AddSingleton<IHostedService>(new RabbitMqMailRelayBootstrapHostedService(
                    CreateBroker(options),
                    MsOptions.Create(options),
                    NullLogger<RabbitMqMailRelayBootstrapHostedService>.Instance,
                    _ => {
                        attempted.TrySetResult();
                        return Task.FromException(new InvalidOperationException("broker unavailable"));
                    }));
                services.AddSingleton<IHostedService>(followingService);
            })
            .Build();
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));

        await host.StartAsync(deadline.Token).WaitAsync(deadline.Token);
        await attempted.Task.WaitAsync(deadline.Token);

        Assert.Multiple(
            () => Assert.False(deadline.IsCancellationRequested),
            () => Assert.True(followingService.Started),
            () => Assert.True(host.Services.GetRequiredService<IHostApplicationLifetime>().ApplicationStarted.IsCancellationRequested));
        await host.StopAsync(deadline.Token);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingHostedService : IHostedService {
        public bool Started { get; private set; }

        public Task StartAsync(CancellationToken cancellationToken) {
            cancellationToken.ThrowIfCancellationRequested();
            Started = true;
            return Task.CompletedTask;
        }

        public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenStoppingDuringDelivery_NacksMessageForRetry() {
        var store = new RecordingQueueStore {
            ThrowCancellationOnMessageClaim = true,
        };
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(CreateRabbitOptions()),
            CreateBroker(CreateRabbitOptions()),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create();
        using var cancellationTokenSource = new CancellationTokenSource();
        await cancellationTokenSource.CancelAsync();

        await InvokeHandleDeliveryAsync(service, channelProxy.Channel, CreateDelivery(Guid.NewGuid()), cancellationTokenSource.Token);

        Assert.True(channelProxy.Nacked);
        Assert.Equal(42UL, channelProxy.NackedDeliveryTag);
        Assert.True(channelProxy.NackRequeue);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenUnexpectedFailureOccurs_AcksForDurablePollingRecovery() {
        var store = new RecordingQueueStore {
            MessageClaimException = new InvalidOperationException("claim failed"),
        };
        MailRelayBrokerOptions options = CreateRabbitOptions();
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(options),
            CreateBroker(options),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create();

        await InvokeHandleDeliveryAsync(service, channelProxy.Channel, CreateDelivery(Guid.NewGuid()), CancellationToken.None);

        Assert.True(channelProxy.Acked);
        Assert.False(channelProxy.Nacked);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenPayloadIsInvalid_AcksDelivery() {
        var store = new RecordingQueueStore();
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(CreateRabbitOptions()),
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create();

        await InvokeHandleDeliveryAsync(service, channelProxy.Channel, CreateDelivery("not-a-guid"), CancellationToken.None);

        Assert.True(channelProxy.Acked);
        Assert.Equal(42UL, channelProxy.AckedDeliveryTag);
        Assert.False(store.MessageClaimed);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenMessageCannotBeClaimed_AcksDelivery() {
        var store = new RecordingQueueStore();
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(CreateRabbitOptions()),
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create();
        var emailId = Guid.NewGuid();

        await InvokeHandleDeliveryAsync(service, channelProxy.Channel, CreateDelivery(emailId), CancellationToken.None);

        Assert.True(channelProxy.Acked);
        Assert.Equal(42UL, channelProxy.AckedDeliveryTag);
        Assert.True(store.MessageClaimed);
        Assert.Equal(emailId, store.ClaimedMessageId);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenClaimedMessageSucceeds_AcksDeliveryAndMarksSent() {
        var store = new RecordingQueueStore {
            ClaimedMessage = CreateQueuedMessage(),
        };
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(CreateRabbitOptions()),
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create();

        await InvokeHandleDeliveryAsync(service, channelProxy.Channel, CreateDelivery(store.ClaimedMessage.Id), CancellationToken.None);

        Assert.True(channelProxy.Acked);
        Assert.Equal(store.ClaimedMessage.Id, store.SentMessageId);
    }

    [Fact]
    public async Task RabbitMqConsumer_WhenClaimedMessageIsSuppressed_AcksDeliveryAndMarksSuppressed() {
        var store = new RecordingQueueStore {
            ClaimedMessage = CreateQueuedMessage(),
            SuppressedRecipients = ["recipient@example.com"],
        };
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(CreateRabbitOptions()),
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create();

        await InvokeHandleDeliveryAsync(service, channelProxy.Channel, CreateDelivery(store.ClaimedMessage.Id), CancellationToken.None);

        Assert.True(channelProxy.Acked);
        Assert.Equal(store.ClaimedMessage.Id, store.SuppressedMessageId);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RabbitMqConsumer_DelayBeforeRetry_ReturnsExpectedResultForCancellation(bool cancelBeforeDelay) {
        MailRelayBrokerOptions options = CreateRabbitOptions(connectionRetryDelaySeconds: 0);
        var store = new RecordingQueueStore();
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(options),
            CreateBroker(options),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        using var cancellationTokenSource = new CancellationTokenSource();
        if (cancelBeforeDelay) {
            await cancellationTokenSource.CancelAsync();
        }

        bool delayed = await InvokeDelayBeforeRetryAsync(service, cancellationTokenSource.Token);

        Assert.Equal(!cancelBeforeDelay, delayed);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RabbitMqBootstrap_DelayBeforeRetry_ReturnsExpectedResultForCancellation(bool cancelBeforeDelay) {
        MailRelayBrokerOptions options = CreateRabbitOptions(connectionRetryDelaySeconds: 0);
        var service = new RabbitMqMailRelayBootstrapHostedService(
            CreateBroker(options),
            MsOptions.Create(options),
            NullLogger<RabbitMqMailRelayBootstrapHostedService>.Instance);
        using var cancellationTokenSource = new CancellationTokenSource();
        if (cancelBeforeDelay) {
            await cancellationTokenSource.CancelAsync();
        }

        bool delayed = await InvokeDelayBeforeRetryAsync(service, cancellationTokenSource.Token);

        Assert.Equal(!cancelBeforeDelay, delayed);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RabbitMqConsumer_WhenStoppingRunConsumer_CatchesCancellationAndCancelsOnlyOpenChannel(bool channelIsOpen) {
        var store = new RecordingQueueStore();
        var service = new RabbitMqMailRelayConsumerHostedService(
            MsOptions.Create(CreateRabbitOptions()),
            CreateBroker(new MailRelayBrokerOptions { Backend = MailRelayBrokerOptions.PostgresPollingBackend }),
            store,
            CreateProcessor(store),
            NullLogger<RabbitMqMailRelayConsumerHostedService>.Instance);
        var channelProxy = RabbitMqChannelProxy.Create(channelIsOpen);
        using var cancellationTokenSource = new CancellationTokenSource();

        Task runTask = InvokeRunConsumerAsync(service, channelProxy.Channel, cancellationTokenSource.Token);
        await channelProxy.WaitForConsumeAsync();
        await cancellationTokenSource.CancelAsync();
        await runTask.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.True(channelProxy.QosConfigured);
        Assert.True(channelProxy.Consumed);
        Assert.Equal(channelIsOpen, channelProxy.Canceled);
        if (channelIsOpen) {
            Assert.Equal("consumer-tag", channelProxy.CanceledConsumerTag);
        }
    }

    private static async Task RunUntilRetryAsync(BackgroundService service, Task secondFailure) {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await service.StartAsync(deadline.Token).ConfigureAwait(false);
        await Task.WhenAny(secondFailure, service.ExecuteTask!).WaitAsync(deadline.Token).ConfigureAwait(false);
        await service.StopAsync(deadline.Token).ConfigureAwait(false);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingLogger<T> : ILogger<T> {
        private readonly TaskCompletionSource _secondFailure = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public List<(LogLevel Level, Exception? Exception)> Failures { get; } = [];
        public Task SecondFailure => _secondFailure.Task;

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) {
            if (logLevel >= LogLevel.Warning) {
                Failures.Add((logLevel, exception));
                if (Failures.Count == 2) {
                    _secondFailure.TrySetResult();
                }
            }
        }

        public void AssertSingleWarning(Exception expected) {
            (LogLevel Level, Exception? Exception) warning = Assert.Single(Failures);
            Assert.Equal(LogLevel.Warning, warning.Level);
            Assert.Same(expected, warning.Exception);
        }

        public void AssertBrokerRetried() {
            Assert.True(Failures.Count >= 2);
            Assert.NotSame(Failures[0].Exception, Failures[1].Exception);
            Assert.All(Failures, entry => {
                Assert.Equal(LogLevel.Warning, entry.Level);
                Assert.IsType<BrokerUnreachableException>(entry.Exception);
            });
        }
    }

    private static RabbitMqMailRelayBroker CreateBroker(MailRelayBrokerOptions options) =>
        new(MsOptions.Create(options), NullLogger<RabbitMqMailRelayBroker>.Instance);

    private static MailRelayBrokerOptions CreateRabbitOptions(int port = 5672, int connectionRetryDelaySeconds = 5) =>
        new() {
            Backend = MailRelayBrokerOptions.RabbitMqBackend,
            HostName = "127.0.0.1",
            Port = port,
            UserName = "guest",
            Password = "guest",
            ConnectionRetryDelaySeconds = connectionRetryDelaySeconds,
        };

    private static MailRelayMessageProcessor CreateProcessor(IMailRelayQueueStore store) =>
        new(
            store,
            new SmtpSubmissionService(new NoopRelayDeliveryTransport()),
            NullLogger<MailRelayMessageProcessor>.Instance);

    private static async Task InvokeExecuteAsync(BackgroundService service, CancellationToken cancellationToken) {
        MethodInfo method = service.GetType().GetMethod("ExecuteAsync", BindingFlags.Instance | BindingFlags.NonPublic)!;
        await ((Task)method.Invoke(service, [cancellationToken])!).ConfigureAwait(false);
    }

    private static async Task InvokeHandleDeliveryAsync(
        RabbitMqMailRelayConsumerHostedService service,
        IChannel channel,
        BasicDeliverEventArgs eventArgs,
        CancellationToken cancellationToken) {
        MethodInfo method = service.GetType().GetMethod("HandleDeliveryAsync", BindingFlags.Instance | BindingFlags.NonPublic)!;
        await ((Task)method.Invoke(service, [channel, eventArgs, cancellationToken])!).ConfigureAwait(false);
    }

    private static async Task InvokeRunConsumerAsync(
        RabbitMqMailRelayConsumerHostedService service,
        IChannel channel,
        CancellationToken cancellationToken) {
        MethodInfo method = service.GetType().GetMethod("RunConsumerAsync", BindingFlags.Instance | BindingFlags.NonPublic)!;
        await ((Task)method.Invoke(service, [channel, cancellationToken])!).ConfigureAwait(false);
    }

    private static BasicDeliverEventArgs CreateDelivery(Guid emailId) =>
        CreateDelivery(emailId.ToString("D"));

    private static BasicDeliverEventArgs CreateDelivery(string body) =>
        new(
            consumerTag: "consumer",
            deliveryTag: 42,
            redelivered: false,
            exchange: string.Empty,
            routingKey: string.Empty,
            properties: new BasicProperties(),
            body: Encoding.UTF8.GetBytes(body));

    private static QueuedEmailMessage CreateQueuedMessage() =>
        new(
            QueuedEmailId.New(),
            "sender@example.com",
            "Sender",
            ["recipient@example.com"],
            "Subject",
            "<p>Hello</p>",
            "Hello",
            CorrelationId: null,
            AttemptCount: 1,
            MaxAttempts: 3);

    private static async Task<bool> InvokeDelayBeforeRetryAsync(object service, CancellationToken cancellationToken) {
        MethodInfo method = service.GetType().GetMethod("DelayBeforeRetryAsync", BindingFlags.Instance | BindingFlags.NonPublic)!;
        return await ((Task<bool>)method.Invoke(service, [cancellationToken])!).ConfigureAwait(false);
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoopRelayDeliveryTransport : IRelayDeliveryTransport {
        public Task SendAsync(RelayEmailMessageRequest request, CancellationToken cancellationToken) =>
            Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingQueueStore : IMailRelayQueueStore {
        private readonly TaskCompletionSource _outboxFailed = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Exception? ClaimQueueException { get; init; }
        public Exception? ClaimOutboxException { get; init; }
        public Exception? MessageClaimException { get; init; }
        public CancellationTokenSource? CancelOnClaim { get; init; }
        public bool ThrowCancellationOnMessageClaim { get; init; }
        public QueuedEmailMessage? ClaimedMessage { get; init; }
        public IReadOnlyList<string> SuppressedRecipients { get; init; } = [];
        public IReadOnlyList<MailRelayOutboxMessage> OutboxBatch { get; init; } = [];
        public MailRelayOutboxId? ExpiredClaim { get; init; }
        public List<(MailRelayOutboxId Id, int AttemptCount)> OutboxRenewals { get; } = [];
        public List<MailRelayOutboxId> FailedOutboxIds { get; } = [];
        public int QueueClaimCount { get; private set; }
        public int OutboxClaimCount { get; private set; }
        public bool MessageClaimed { get; private set; }
        public Guid? ClaimedMessageId { get; private set; }
        public Guid? SentMessageId { get; private set; }
        public Guid? SuppressedMessageId { get; private set; }
        public int? FailedOutboxAttemptCount { get; private set; }
        public string FailedOutboxError { get; private set; } = string.Empty;

        public Task WaitForOutboxFailureAsync() => _outboxFailed.Task.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        public Task<QueuedEmailId> EnqueueAsync(RelayEmailMessageRequest request, CancellationToken cancellationToken) =>
            Task.FromResult(new QueuedEmailId(Guid.NewGuid()));

        public async Task<IReadOnlyList<QueuedEmailMessage>> ClaimDueBatchAsync(CancellationToken cancellationToken) {
            QueueClaimCount++;
            if (CancelOnClaim is not null) {
                await CancelOnClaim.CancelAsync().ConfigureAwait(false);
                cancellationToken.ThrowIfCancellationRequested();
            }

            return ClaimQueueException is null ? [] : throw ClaimQueueException;
        }

        public Task<QueuedEmailMessage?> TryClaimMessageByIdAsync(QueuedEmailId id, CancellationToken cancellationToken) {
            MessageClaimed = true;
            ClaimedMessageId = id;
            if (ThrowCancellationOnMessageClaim) {
                return Task.FromException<QueuedEmailMessage?>(new OperationCanceledException(cancellationToken));
            }

            return MessageClaimException is null
                ? Task.FromResult(ClaimedMessage)
                : Task.FromException<QueuedEmailMessage?>(MessageClaimException);
        }

        public async Task<IReadOnlyList<MailRelayOutboxMessage>> ClaimOutboxBatchAsync(CancellationToken cancellationToken) {
            OutboxClaimCount++;
            if (CancelOnClaim is not null) {
                await CancelOnClaim.CancelAsync().ConfigureAwait(false);
                cancellationToken.ThrowIfCancellationRequested();
            }

            if (ClaimOutboxException is not null) {
                throw ClaimOutboxException;
            }
            return OutboxClaimCount == 1 ? OutboxBatch : [];
        }

        public Task<bool> RenewOutboxClaimAsync(MailRelayOutboxId id, int attemptCount, CancellationToken cancellationToken) {
            OutboxRenewals.Add((id, attemptCount));
            return Task.FromResult(id != ExpiredClaim);
        }

        public Task MarkOutboxPublishedAsync(MailRelayOutboxId id, int attemptCount, CancellationToken cancellationToken) => Task.CompletedTask;

        public Task MarkOutboxFailedAsync(MailRelayOutboxId id, int attemptCount, string error, CancellationToken cancellationToken) {
            FailedOutboxIds.Add(id);
            FailedOutboxAttemptCount = attemptCount;
            FailedOutboxError = error;
            _outboxFailed.TrySetResult();
            return Task.CompletedTask;
        }

        public Task<MailRelayInboxClaimResult> TryClaimInboxMessageAsync(
            string consumerName,
            string messageKey,
            CancellationToken cancellationToken) =>
            Task.FromResult(new MailRelayInboxClaimResult(Claimed: true, Guid.NewGuid()));

        public Task MarkInboxProcessedAsync(Guid id, CancellationToken cancellationToken) => Task.CompletedTask;

        public Task MarkInboxFailedAsync(Guid id, string error, CancellationToken cancellationToken) => Task.CompletedTask;

        public Task<bool> RenewClaimAsync(QueuedEmailId id, int attemptCount, CancellationToken cancellationToken) => Task.FromResult(true);

        public Task MarkSentAsync(QueuedEmailId id, int attemptCount, CancellationToken cancellationToken) {
            SentMessageId = id;
            return Task.CompletedTask;
        }

        public Task MarkSuppressedAsync(QueuedEmailId id, int attemptCount, IReadOnlyCollection<string> recipients, CancellationToken cancellationToken) {
            SuppressedMessageId = id;
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<MailRelaySuppressionEntry>> GetSuppressionsAsync(string? email, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MailRelaySuppressionEntry>>([]);

        public Task UpsertSuppressionAsync(CreateSuppressionRequest request, CancellationToken cancellationToken) =>
            Task.CompletedTask;

        public Task<IReadOnlyList<MailRelayDeliveryEventEntry>> GetDeliveryEventsAsync(string? email, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MailRelayDeliveryEventEntry>>([]);

        public Task<bool> RemoveSuppressionAsync(string email, CancellationToken cancellationToken) =>
            Task.FromResult(false);

        public Task<IReadOnlyList<string>> GetSuppressedRecipientsAsync(
            IReadOnlyCollection<string> recipients,
            CancellationToken cancellationToken) =>
            Task.FromResult(SuppressedRecipients);

        public Task<MailRelayQueueStats> GetStatsAsync(CancellationToken cancellationToken) =>
            Task.FromResult(new MailRelayQueueStats(0, 0, 0, 0, 0, 0));

        public Task<MailRelayMessageDetails?> GetMessageDetailsAsync(QueuedEmailId id, CancellationToken cancellationToken) =>
            Task.FromResult<MailRelayMessageDetails?>(null);

        public Task<DateTimeOffset?> MarkFailedAttemptAsync(QueuedEmailFailureDecision decision, CancellationToken cancellationToken) =>
            Task.FromResult<DateTimeOffset?>(null);
    }

    [ExcludeFromCodeCoverage]
    private class RabbitMqChannelProxy : DispatchProxy {
        private readonly TaskCompletionSource _consumed = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public IChannel Channel => (IChannel)(object)this;
        public bool IsOpen { get; private set; } = true;
        public bool QosConfigured { get; private set; }
        public bool Consumed { get; private set; }
        public bool Canceled { get; private set; }
        public string? CanceledConsumerTag { get; private set; }
        public bool Acked { get; private set; }
        public ulong AckedDeliveryTag { get; private set; }
        public bool Nacked { get; private set; }
        public ulong NackedDeliveryTag { get; private set; }
        public bool NackRequeue { get; private set; }

        public static RabbitMqChannelProxy Create(bool isOpen = true) {
            object proxy = Create<IChannel, RabbitMqChannelProxy>();
            var channelProxy = (RabbitMqChannelProxy)proxy;
            channelProxy.IsOpen = isOpen;
            return channelProxy;
        }

        public Task WaitForConsumeAsync() => _consumed.Task.WaitAsync(TimeSpan.FromSeconds(5), CancellationToken.None);

        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) {
            ArgumentNullException.ThrowIfNull(targetMethod);

            if (string.Equals(targetMethod.Name, "get_" + nameof(IChannel.IsOpen), StringComparison.Ordinal)) {
                return IsOpen;
            }

            if (string.Equals(targetMethod.Name, nameof(IChannel.BasicQosAsync), StringComparison.Ordinal)) {
                QosConfigured = true;
                return CreateCompletedAsyncResult(targetMethod);
            }

            if (string.Equals(targetMethod.Name, nameof(IChannel.BasicConsumeAsync), StringComparison.Ordinal)) {
                Consumed = true;
                _consumed.TrySetResult();
                if (targetMethod.ReturnType == typeof(ValueTask<string>)) {
                    return new ValueTask<string>("consumer-tag");
                }

                return Task.FromResult("consumer-tag");
            }

            if (string.Equals(targetMethod.Name, nameof(IChannel.BasicCancelAsync), StringComparison.Ordinal)) {
                Canceled = true;
                CanceledConsumerTag = (string)args![0]!;
                return CreateCompletedAsyncResult(targetMethod);
            }

            if (string.Equals(targetMethod.Name, nameof(IChannel.BasicAckAsync), StringComparison.Ordinal)) {
                Acked = true;
                AckedDeliveryTag = (ulong)args![0]!;
                return CreateCompletedAsyncResult(targetMethod);
            }

            if (string.Equals(targetMethod.Name, nameof(IChannel.BasicNackAsync), StringComparison.Ordinal)) {
                Nacked = true;
                NackedDeliveryTag = (ulong)args![0]!;
                NackRequeue = (bool)args[2]!;
                return CreateCompletedAsyncResult(targetMethod);
            }

            if (targetMethod.ReturnType == typeof(ValueTask)) {
                return new ValueTask();
            }

            if (targetMethod.ReturnType == typeof(ValueTask<bool>)) {
                return new ValueTask<bool>(result: false);
            }

            if (targetMethod.ReturnType == typeof(Task)) {
                return Task.CompletedTask;
            }

            return targetMethod.ReturnType.IsValueType
                ? Activator.CreateInstance(targetMethod.ReturnType)
                : null;
        }

        private static object CreateCompletedAsyncResult(MethodInfo targetMethod) =>
            targetMethod.ReturnType == typeof(ValueTask)
                ? new ValueTask()
                : Task.CompletedTask;
    }
}
