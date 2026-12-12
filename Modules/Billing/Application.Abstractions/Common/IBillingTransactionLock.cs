namespace FoodDiary.Modules.Billing.Application.Abstractions.Common;

/// <summary>Joins an existing transaction without committing the caller's changes.</summary>
public interface IBillingTransactionLock {
    Task AcquireAsync(string serializationKey, CancellationToken cancellationToken);
}
