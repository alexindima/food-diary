namespace FoodDiary.Email.Contracts.Email.Common;

public interface IEmailLoginCodeEligibility {
    const string Purpose = "email_login_code";

    Task<bool> CanDeliverAsync(Guid deliveryId, string recipient, DateTime nowUtc, CancellationToken cancellationToken);
}
