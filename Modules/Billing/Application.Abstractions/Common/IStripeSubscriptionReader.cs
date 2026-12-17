using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Abstractions.Common;

public interface IStripeSubscriptionReader {
    Task<Result<BillingWebhookEventModel>> RefreshAsync(BillingWebhookEventModel observation, CancellationToken cancellationToken);
}
