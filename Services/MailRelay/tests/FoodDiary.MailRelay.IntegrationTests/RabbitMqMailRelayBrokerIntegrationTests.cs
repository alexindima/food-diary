using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.MailRelay.Application.Queue.Models;
using FoodDiary.MailRelay.Domain.Emails;
using System.Text;
using FoodDiary.MailRelay.Infrastructure.Options;
using FoodDiary.MailRelay.Infrastructure.Services;
using FoodDiary.MailRelay.IntegrationTests.TestInfrastructure;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using RabbitMQ.Client;

namespace FoodDiary.MailRelay.IntegrationTests;

[Collection("mailrelay-environment")]
[ExcludeFromCodeCoverage]
public sealed class RabbitMqMailRelayBrokerIntegrationTests(MailRelayEnvironmentFixture fixture) {
    [RequiresDockerFact]
    public async Task Broker_DeclaresTopologyAndRoutesOutboundDeadLetterAndRetryMessages() {
        fixture.EnsureAvailable();
        MailRelayBrokerOptions options = CreateOptions();
        var broker = new RabbitMqMailRelayBroker(
            MsOptions.Create(options),
            NullLogger<RabbitMqMailRelayBroker>.Instance);

        await broker.DeclareTopologyAsync(CancellationToken.None);
        await broker.CheckReadyAsync(CancellationToken.None);

        var outboundId = Guid.NewGuid();
        await broker.PublishOutboundAsync(new QueuedEmailId(outboundId), CancellationToken.None);
        Assert.Equal(outboundId.ToString("D"), await WaitForRabbitMessageAsync(options, options.QueueName));

        var deadLetterId = Guid.NewGuid();
        await broker.PublishDeadLetterAsync(new QueuedEmailId(deadLetterId), CancellationToken.None);
        Assert.Equal(deadLetterId.ToString("D"), await WaitForRabbitMessageAsync(options, options.DeadLetterQueueName));

        var retryId = Guid.NewGuid();
        await broker.PublishRetryAsync(new QueuedEmailId(retryId), TimeSpan.FromMilliseconds(50), CancellationToken.None);
        Assert.Equal(retryId.ToString("D"), await WaitForRabbitMessageAsync(options, options.QueueName));
    }

    [RequiresDockerFact]
    public async Task PublishedBeforeInterruption_ReclaimedOutboxDoesNotClaimTheEmailTwice() {
        fixture.EnsureAvailable();
        MailRelayBrokerOptions options = CreateOptions();
        var broker = new RabbitMqMailRelayBroker(MsOptions.Create(options), NullLogger<RabbitMqMailRelayBroker>.Instance);
        await broker.DeclareTopologyAsync(CancellationToken.None);
        await using var source = NpgsqlDataSource.Create(await fixture.CreateIsolatedDatabaseAsync());
        var store = new MailRelayQueueStore(source, MsOptions.Create(new MailRelayQueueOptions()), TimeProvider.System);
        await store.EnsureSchemaAsync(CancellationToken.None);
        QueuedEmailId email = await store.EnqueueAsync(new RelayEmailMessageRequest(
            "sender@example.com", "FoodDiary", ["user@example.com"], "Subject", "<p>Hello</p>", "Hello",
            "correlation", Guid.NewGuid().ToString("N")), CancellationToken.None);

        MailRelayOutboxMessage original = Assert.Single(await store.ClaimOutboxBatchAsync(CancellationToken.None));
        await broker.PublishOutboundAsync(original.EmailId, CancellationToken.None);
        string first = await WaitForRabbitMessageAsync(options, options.QueueName);
        Assert.Equal(email.ToString(), first);
        QueuedEmailMessage? delivery = await store.TryClaimMessageByIdAsync(email, CancellationToken.None);
        Assert.NotNull(delivery);
        await store.MarkSentAsync(email, delivery.AttemptCount, CancellationToken.None);

        // Broker accepted the publication, then the publisher stopped before recording the outcome.
        await using NpgsqlCommand expire = source.CreateCommand(
            "update mailrelay_outbox_messages set locked_at_utc = now() - interval '1 hour' where id = @id");
        expire.Parameters.AddWithValue("id", original.Id.Value);
        Assert.Equal(1, await expire.ExecuteNonQueryAsync());
        MailRelayOutboxMessage reclaimed = Assert.Single(await store.ClaimOutboxBatchAsync(CancellationToken.None));
        await broker.PublishOutboundAsync(reclaimed.EmailId, CancellationToken.None);
        await store.MarkOutboxPublishedAsync(reclaimed.Id, reclaimed.AttemptCount, CancellationToken.None);

        string duplicate = await WaitForRabbitMessageAsync(options, options.QueueName);
        Assert.Equal(first, duplicate);
        Assert.Null(await store.TryClaimMessageByIdAsync(email, CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task ReadinessChecker_WhenDatabaseIsReady_Completes() {
        fixture.EnsureAvailable();
        var dataSource = NpgsqlDataSource.Create(await fixture.CreateIsolatedDatabaseAsync().ConfigureAwait(false));
        await using (dataSource.ConfigureAwait(false)) {
            var checker = new MailRelayReadinessChecker(dataSource);

            await checker.CheckReadyAsync(CancellationToken.None).ConfigureAwait(false);
        }
    }

    private MailRelayBrokerOptions CreateOptions() {
        string suffix = Guid.NewGuid().ToString("N");
        return new MailRelayBrokerOptions {
            Backend = MailRelayBrokerOptions.RabbitMqBackend,
            HostName = fixture.RabbitMqHostName,
            Port = fixture.RabbitMqPort,
            UserName = "guest",
            Password = "guest",
            QueueName = $"fooddiary.mailrelay.test.outbound.{suffix}",
            OutboundExchangeName = $"fooddiary.mailrelay.test.{suffix}",
            RetryExchangeName = $"fooddiary.mailrelay.test.retry.{suffix}",
            RetryQueueName = $"fooddiary.mailrelay.test.outbound.retry.{suffix}",
            RetryDelayMilliseconds = 50,
            DeadLetterExchangeName = $"fooddiary.mailrelay.test.dead.{suffix}",
            DeadLetterQueueName = $"fooddiary.mailrelay.test.outbound.dead.{suffix}",
        };
    }

    private static async Task<string> WaitForRabbitMessageAsync(
        MailRelayBrokerOptions options,
        string queueName) {
        DateTime deadline = DateTime.UtcNow.AddSeconds(10);
        while (DateTime.UtcNow < deadline) {
            string? message = await TryGetRabbitMessageAsync(options, queueName).ConfigureAwait(false);
            if (message is not null) {
                return message;
            }

            await Task.Delay(100).ConfigureAwait(false);
        }

        throw new TimeoutException($"RabbitMQ message was not available in queue '{queueName}'.");
    }

    private static async Task<string?> TryGetRabbitMessageAsync(
        MailRelayBrokerOptions options,
        string queueName) {
        var factory = new ConnectionFactory {
            HostName = options.HostName,
            Port = options.Port,
            UserName = options.UserName,
            Password = options.Password,
            VirtualHost = options.VirtualHost,
        };
        IConnection connection = await factory.CreateConnectionAsync(CancellationToken.None).ConfigureAwait(false);
        await using (connection.ConfigureAwait(false)) {
            IChannel channel = await connection.CreateChannelAsync(cancellationToken: CancellationToken.None).ConfigureAwait(false);
            await using (channel.ConfigureAwait(false)) {
                BasicGetResult? result = await channel.BasicGetAsync(
                    queueName,
                    autoAck: true,
                    cancellationToken: CancellationToken.None).ConfigureAwait(false);

                return result is null ? null : Encoding.UTF8.GetString(result.Body.ToArray());
            }
        }
    }
}
