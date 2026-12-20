using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Outbox.Infrastructure.Options;
using FoodDiary.Outbox.Infrastructure.Persistence;
using FoodDiary.Email.Contracts.Email.Common;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace FoodDiary.Email.Infrastructure.Persistence;

internal sealed class EmailOutboxProcessor(
    SharedPersistenceDbContext context,
    IEmailTransport emailTransport,
    IOptions<OutboxProcessingOptions> options,
    TimeProvider timeProvider,
    ILogger<EmailOutboxProcessor> logger,
    IInvitationEmailEligibility? invitationEligibility = null,
    IEmailLoginCodeEligibility? loginCodeEligibility = null) : IEmailOutboxProcessor {
    public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) =>
        OutboxProcessingEngine.ProcessDueAsync(
            context,
            context.EmailOutbox,
            "\"EmailOutbox\"",
            "email",
            batchSize,
            options.Value,
            timeProvider,
            (message, token) => DeliverAsync(message.ToEmailMessage(), token),
            static message => message.Id,
            logger,
            cancellationToken: cancellationToken);

    private async Task DeliverAsync(EmailMessage message, CancellationToken cancellationToken) {
        if (message.Purpose is IInvitationEmailEligibility.Purpose or IEmailLoginCodeEligibility.Purpose) {
            // Only the original, still eligible recipient may receive a time-sensitive message.
            if (message.ToAddresses.Count != 1 ||
                !Guid.TryParseExact(message.CorrelationId, "N", out Guid ownerId) || ownerId == Guid.Empty) {
                return;
            }
            DateTime nowUtc = timeProvider.GetUtcNow().UtcDateTime;
            if (message.Purpose is IInvitationEmailEligibility.Purpose) {
                if (invitationEligibility is null) {
                    throw new InvalidOperationException("Invitation eligibility is unavailable.");
                }
                if (!await invitationEligibility.CanDeliverAsync(ownerId, message.ToAddresses[0], nowUtc, cancellationToken)) {
                    return;
                }
            } else {
                if (loginCodeEligibility is null) {
                    throw new InvalidOperationException("Sign-in code eligibility is unavailable.");
                }
                if (!await loginCodeEligibility.CanDeliverAsync(ownerId, message.ToAddresses[0], nowUtc, cancellationToken)) {
                    return;
                }
            }
            // Correlation is internal to the owner check. Only the delivery idempotency key leaves the outbox.
            message = message with { CorrelationId = null };
        }
        await emailTransport.SendAsync(message, cancellationToken);
    }
}
