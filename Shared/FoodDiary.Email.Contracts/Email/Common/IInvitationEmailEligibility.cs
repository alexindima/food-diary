namespace FoodDiary.Email.Contracts.Email.Common;

public interface IInvitationEmailEligibility {
    const string Purpose = "dietologist_invitation";

    Task<bool> CanDeliverAsync(Guid invitationId, string recipient, DateTime nowUtc, CancellationToken cancellationToken);
}
