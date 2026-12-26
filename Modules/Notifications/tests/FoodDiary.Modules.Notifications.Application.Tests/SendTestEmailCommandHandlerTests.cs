using FluentValidation.Results;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Notifications.Application.Commands.SendTestEmail;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendTestEmail;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using Microsoft.Extensions.Logging.Abstractions;

namespace FoodDiary.Modules.Notifications.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class SendTestEmailCommandHandlerTests {
    private readonly IUserEmailRecipientReader _recipients = Substitute.For<IUserEmailRecipientReader>();
    private readonly IEmailTransport _transport = Substitute.For<IEmailTransport>();
    private readonly UserId _userId = new(Guid.NewGuid());

    [Theory]
    [InlineData(" RU-ru ", "ru", "Тестовое письмо FoodDiary", "Если кнопка не работает")]
    [InlineData("en-GB", "en", "FoodDiary test email", "If the button doesn't work")]
    [InlineData(" ", "en", "FoodDiary test email", "main email dispatch path is working")]
    [InlineData(null, "en", "FoodDiary test email", "main email dispatch path is working")]
    public async Task Handle_ImmediatelySendsLocalizedMessageToCurrentUser(string? language, string locale, string subject, string fragment) {
        using var cancellation = new CancellationTokenSource();
        SetRecipient("recipient@example.com", language);
        EmailMessage? sent = null;
        _transport.SendAsync(Arg.Do<EmailMessage>(message => sent = message), cancellation.Token).Returns(Task.CompletedTask);

        Result result = await CreateHandler().Handle(new SendTestEmailCommand(_userId.Value), cancellation.Token);

        ResultAssert.Success(result);
        await _recipients.Received(1).GetEmailRecipientAsync(_userId, cancellation.Token);
        await _transport.Received(1).SendAsync(Arg.Any<EmailMessage>(), cancellation.Token);
        Assert.NotNull(sent);
        Assert.Equal("recipient@example.com", Assert.Single(sent.ToAddresses));
        Assert.Equal("sender@example.com", sent.FromAddress);
        Assert.Equal(subject, sent.Subject);
        Assert.Equal("template_test", sent.Purpose);
        Assert.Contains($"<html lang=\"{locale}\">", sent.HtmlBody, StringComparison.Ordinal);
        Assert.Contains(fragment, sent.HtmlBody, StringComparison.Ordinal);
        Assert.Contains("href=\"https://example.com\"", sent.HtmlBody, StringComparison.Ordinal);
        Assert.Contains("MailRelay", sent.HtmlBody, StringComparison.Ordinal);
        Assert.Contains("MailRelay", sent.TextBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Handle_EmptyIdFailsBeforeRead() {
        var command = new SendTestEmailCommand(Guid.Empty);
        ValidationResult validation = await new SendTestEmailCommandValidator().ValidateAsync(command, CancellationToken.None);
        Assert.Equal("Authentication.InvalidToken", Assert.Single(validation.Errors).ErrorCode);

        Result result = await CreateHandler().Handle(command, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Empty(_recipients.ReceivedCalls());
        Assert.Empty(_transport.ReceivedCalls());
    }

    [Theory]
    [InlineData(null)]
    [InlineData(" ")]
    public async Task Handle_MissingAddressFailsWithoutDispatch(string? email) {
        SetRecipient(email);

        Result result = await CreateHandler().Handle(new SendTestEmailCommand(_userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("User.EmailRequired", result.Error.Code);
        Assert.Empty(_transport.ReceivedCalls());
    }

    [Fact]
    public async Task Handle_InaccessibleUserFailsWithoutDispatch() {
        _recipients.GetEmailRecipientAsync(_userId, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<UserEmailRecipientModel>(AuthenticationErrors.InvalidToken));

        Result result = await CreateHandler().Handle(new SendTestEmailCommand(_userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.Empty(_transport.ReceivedCalls());
    }

    [Fact]
    public async Task Handle_TransportFailurePreservesPublicError() {
        SetRecipient("recipient@example.com");
        _transport.SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("transport failed")));

        Result result = await CreateHandler().Handle(new SendTestEmailCommand(_userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Failed to send test email.", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Handle_CancelledDispatchPropagatesCancellation() {
        using var cancellation = new CancellationTokenSource();
        SetRecipient("recipient@example.com");
        _transport.SendAsync(Arg.Any<EmailMessage>(), cancellation.Token).Returns(async _ => {
            await cancellation.CancelAsync();
            cancellation.Token.ThrowIfCancellationRequested();
        });

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            CreateHandler().Handle(new SendTestEmailCommand(_userId.Value), cancellation.Token));
    }

    private void SetRecipient(string? email, string? language = null) =>
        _recipients.GetEmailRecipientAsync(_userId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserEmailRecipientModel(email, language)));

    private SendTestEmailCommandHandler CreateHandler() =>
        new(_recipients, new EmailOptions { FromAddress = "sender@example.com", FrontendBaseUrl = "https://example.com" },
            _transport, NullLogger<SendTestEmailCommandHandler>.Instance);
}
