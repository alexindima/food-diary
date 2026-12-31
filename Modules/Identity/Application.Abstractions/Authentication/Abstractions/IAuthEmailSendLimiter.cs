namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public interface IAuthEmailSendLimiter {
    Task<bool> TryAcquireAsync(string email, AuthEmailPurpose purpose, CancellationToken cancellationToken);
}
