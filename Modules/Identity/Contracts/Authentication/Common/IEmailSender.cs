namespace FoodDiary.Modules.Identity.Contracts.Authentication.Common;

public interface IEmailSender {
    Task SendEmailLoginCodeAsync(EmailLoginCodeMessage message, CancellationToken cancellationToken);
    Task SendEmailVerificationAsync(EmailVerificationMessage message, CancellationToken cancellationToken);
    Task SendPasswordResetAsync(PasswordResetMessage message, CancellationToken cancellationToken);
    Task SendAccountCreatedAsync(AccountCreatedMessage message, CancellationToken cancellationToken);
    Task SendTestEmailAsync(TestEmailMessage message, CancellationToken cancellationToken);
}
