using Microsoft.Extensions.Options;

namespace FoodDiary.MailRelay.Infrastructure.Services;

public sealed class MailRelayOutboxPublisherHostedService(
    RabbitMqMailRelayBroker broker,
    IOptions<MailRelayBrokerOptions> brokerOptions,
    IMailRelayQueueStore queueStore,
    ILogger<MailRelayOutboxPublisherHostedService> logger) : BackgroundService {
    private readonly MailRelayBrokerOptions _brokerOptions = brokerOptions.Value;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken) {
        if (!string.Equals(_brokerOptions.Backend, MailRelayBrokerOptions.RabbitMqBackend, StringComparison.Ordinal)) {
            logger.LogInformation("Mail relay outbox publisher is disabled because backend mode is {Backend}.", _brokerOptions.Backend);
            return;
        }

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));

        do {
            try {
                IReadOnlyList<MailRelayOutboxMessage> batch = await queueStore.ClaimOutboxBatchAsync(stoppingToken);
                if (batch.Count == 0) {
                    continue;
                }

                foreach (MailRelayOutboxMessage message in batch) {
                    try {
                        await PublishClaimAsync(message, stoppingToken);
                    } catch (MailRelayClaimLostException) {
                        logger.LogWarning("Mail relay outbox claim expired for {OutboxMessageId}.", message.Id);
                    }
                }
            } catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) {
                break;
            } catch (Exception ex) {
                logger.LogError(ex, "Mail relay outbox publisher iteration failed.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task PublishClaimAsync(MailRelayOutboxMessage message, CancellationToken cancellationToken) {
        // Later items may already have expired while the first was being published.
        if (!await queueStore.RenewOutboxClaimAsync(message.Id, message.AttemptCount, cancellationToken)) {
            return;
        }

        try {
            await broker.PublishOutboundAsync(message.EmailId, cancellationToken);
        } catch (Exception ex) when (!cancellationToken.IsCancellationRequested) {
            await queueStore.MarkOutboxFailedAsync(message.Id, message.AttemptCount, ex.ToString(), cancellationToken);
            logger.LogWarning(ex, "Mail relay outbox publish failed for outbox message {OutboxMessageId}.", message.Id);
            return;
        }

        await queueStore.MarkOutboxPublishedAsync(message.Id, message.AttemptCount, cancellationToken);
    }
}
