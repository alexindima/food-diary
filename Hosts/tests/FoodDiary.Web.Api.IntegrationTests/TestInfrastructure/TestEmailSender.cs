using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using System.Collections.Concurrent;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

[ExcludeFromCodeCoverage]
public sealed class TestEmailSender : IEmailSender {
    private readonly ConcurrentDictionary<string, PasswordResetMessage> _passwordResetMessages = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, EmailVerificationMessage> _emailVerificationMessages = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, EmailLoginCodeMessage> _emailLoginCodeMessages = new(StringComparer.OrdinalIgnoreCase);

    public Task SendEmailLoginCodeAsync(EmailLoginCodeMessage message, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        _emailLoginCodeMessages[message.Email] = message;
        return Task.CompletedTask;
    }

    public Task SendEmailVerificationAsync(EmailVerificationMessage message, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        _emailVerificationMessages[message.ToEmail] = message;
        return Task.CompletedTask;
    }

    public Task SendPasswordResetAsync(PasswordResetMessage message, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        _passwordResetMessages[message.ToEmail] = message;
        return Task.CompletedTask;
    }

    public Task SendAccountCreatedAsync(AccountCreatedMessage message, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.CompletedTask;
    }

    public Task SendTestEmailAsync(TestEmailMessage message, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.CompletedTask;
    }

    public PasswordResetMessage GetRequiredPasswordResetMessage(string email) {
        return _passwordResetMessages.TryGetValue(email, out PasswordResetMessage? message)
            ? message
            : throw new InvalidOperationException($"Password reset message for '{email}' was not captured.");
    }

    public void Clear() {
        _passwordResetMessages.Clear();
        _emailVerificationMessages.Clear();
        _emailLoginCodeMessages.Clear();
    }

    public EmailLoginCodeMessage GetRequiredEmailLoginCodeMessage(string email) =>
        _emailLoginCodeMessages.TryGetValue(email, out EmailLoginCodeMessage? message)
            ? message
            : throw new InvalidOperationException("Email sign-in code was not captured.");

    public string GetRequiredEmailVerificationToken(string email) =>
        _emailVerificationMessages.TryGetValue(email, out EmailVerificationMessage? message)
            ? message.Token
            : throw new InvalidOperationException("Email verification was not captured.");
}
