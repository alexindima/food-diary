using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;

internal sealed class EmailLoginCodeEligibility(
    IdentityDbContext context,
    IUserAuthenticationIdentityService users) : IEmailLoginCodeEligibility {
    public async Task<bool> CanDeliverAsync(Guid deliveryId, string recipient, DateTime nowUtc, CancellationToken cancellationToken) {
        UserEmailLoginTargetModel? target = await users.GetEmailLoginTargetAsync(recipient, cancellationToken);
        if (target is null) {
            return false;
        }

        string emailHash = EmailLoginCodeStore.EmailHash(recipient);
        Guid? challengeId = await context.EmailLoginChallenges.AsNoTracking()
            .Where(challenge => challenge.EmailHash == emailHash && challenge.AttemptsLeft > 0 && challenge.ExpiresAtUtc > nowUtc)
            .Select(challenge => (Guid?)challenge.ChallengeId).SingleOrDefaultAsync(cancellationToken);
        return challengeId is { } id && EmailLoginProof.DeliveryId(id, target) == deliveryId;
    }
}
