namespace FoodDiary.Modules.Identity.Contracts.Authentication.Common;

public sealed record EmailLoginCodeMessage(
    string Email,
    string Code,
    string? Language,
    int LifetimeMinutes,
    Guid DeliveryId) {
    public override string ToString() => nameof(EmailLoginCodeMessage);
}
