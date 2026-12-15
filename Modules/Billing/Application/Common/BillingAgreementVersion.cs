using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Common;

internal static class BillingAgreementVersion {
    // One local subscription can represent multiple provider agreements over its lifetime.
    // Keep the value stable across renewals and cancellation retries for the same agreement.
    public static string Create(Guid subscriptionId, string provider, string customerId, string agreementId) {
        string identity = FormattableString.Invariant($"{subscriptionId:N}:{provider.Length}:{provider}{customerId.Length}:{customerId}{agreementId}");
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(identity)));
    }

    public static string FromSubscription(BillingSubscription subscription) =>
        Create(subscription.Id, subscription.Provider, subscription.ExternalCustomerId,
            subscription.ExternalSubscriptionId ?? throw new InvalidOperationException("A provider agreement is required."));
}
