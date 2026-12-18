namespace FoodDiary.Modules.Billing.Application.Abstractions.Common;

public interface IBillingWebhookEventReadRepository {
    Task<bool> ExistsAsync(string provider, string eventId, CancellationToken cancellationToken = default);

    Task<bool> HasPendingActivationAsync(string provider, string customerId, CancellationToken cancellationToken);
}
