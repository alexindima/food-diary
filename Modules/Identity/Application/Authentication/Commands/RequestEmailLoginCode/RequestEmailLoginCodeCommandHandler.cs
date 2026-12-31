using System.Globalization;
using System.Security.Cryptography;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestEmailLoginCode;

public sealed class RequestEmailLoginCodeCommandHandler(
    IUserAuthenticationIdentityService users,
    IEmailLoginCodeStore codes,
    IEmailSender sender,
    IAuthEmailSendLimiter limiter) : ICommandHandler<RequestEmailLoginCodeCommand, Result> {
    public async Task<Result> Handle(RequestEmailLoginCodeCommand command, CancellationToken cancellationToken) {
        UserEmailLoginTargetModel? target = await users.GetEmailLoginTargetAsync(command.Email, cancellationToken);
        if (target is null || (command.ExistingAccountOnly && target.UserId is null) ||
            !await limiter.TryAcquireAsync(target.Email, AuthEmailPurpose.EmailLoginCode, cancellationToken)) {
            return Result.Success();
        }

        target = target with { Language = target.Language ?? command.Language };
        string code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6", CultureInfo.InvariantCulture);
        var proof = EmailLoginProof.Create(target, code);
        if (await codes.TryIssueAsync(proof, cancellationToken)) {
            await sender.SendEmailLoginCodeAsync(
                new EmailLoginCodeMessage(target.Email, code, target.Language, EmailLoginProof.LifetimeMinutes,
                    EmailLoginProof.DeliveryId(proof.ChallengeId, target)),
                cancellationToken);
        }

        // An ineligible or throttled address has the same public response as a successful enqueue.
        return Result.Success();
    }
}
