using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.ResolveEmailTemplate;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Dietologist.Application.Services;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class EmailSenderTests {
    [Fact]
    public async Task EmailVerificationTemplateReplacesCaseInsensitiveLinkAndBrandTokensInEveryBody() {
        Dictionary<(string Key, string Locale), EmailTemplateContent> templates = new() {
            [("email_verification", "en")] = new("{{BRAND}} confirmation", "<a href=\"{{LINK}}\">{{brand}}</a>", "{{Brand}} {{link}}"),
        };
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new EmailSender(CreateOptions(fromName: "FD"), CreateTemplateSender(templates), CreateSuccessfulTransport(), outbox);

        await sender.SendEmailVerificationAsync(new EmailVerificationMessage("user@example.test", "user-id", "proof", "en", ClientOrigin: null), CancellationToken.None);

        Assert.Equal("FD confirmation", getSent().Subject);
        Assert.Contains(">FD</a>", getSent().Body, StringComparison.Ordinal);
        Assert.Contains("proof", getSent().Body, StringComparison.Ordinal);
        Assert.DoesNotContain("{{", getSent().Body, StringComparison.Ordinal);
        Assert.Contains(getSent().AlternateViewBodies, body => body.StartsWith("FD https://", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("en", "en", "Your FoodDiary account is ready", "Temporary password", "Sign in")]
    [InlineData("ru-RU", "ru", "Ваш аккаунт FoodDiary создан", "Временный пароль", "Войти")]
    public async Task SendAccountCreated_WithFallback_BuildsCredentialsMessage(string language, string locale, string subject, string passwordLabel, string signInLabel) {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new EmailSender(
            CreateOptions(fromName: ""),
            CreateTemplateSender(),
            CreateSuccessfulTransport(),
            outbox);

        await sender.SendAccountCreatedAsync(
            new AccountCreatedMessage("admin@example.com", "Temp-123", language, ClientOrigin: null),
            CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(subject, getSent().Subject),
            () => Assert.Contains("admin@example.com", getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains("Temp-123", getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains("https://app.example/login", getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains($"<html lang=\"{locale}\">", getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains(passwordLabel, getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains($">{signInLabel}</a>", getSent().Body, StringComparison.Ordinal));
    }

    [Fact]
    public async Task SendAccountCreated_WithTemplate_AppliesEveryToken() {
        Dictionary<(string Key, string Locale), EmailTemplateContent> templates = new() {
            [("account_created", "ru")] = new(
                "{{brand}} {{email}}",
                "{{temporaryPassword}} {{loginLink}}",
                "{{link}}"),
        };
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new EmailSender(
            CreateOptions(fromName: "FD", allowedFrontendBaseUrls: ["https://tenant.example"]),
            CreateTemplateSender(templates),
            CreateSuccessfulTransport(),
            outbox);

        await sender.SendAccountCreatedAsync(
            new AccountCreatedMessage("admin@example.com", "Temp-123", "ru-RU", "https://tenant.example/path"),
            CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal("FD admin@example.com", getSent().Subject),
            () => Assert.Equal("Temp-123 https://tenant.example/login", getSent().Body),
            () => Assert.Contains(
                getSent().AlternateViewBodies,
                body => string.Equals(body, "https://tenant.example/login", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task SendAccountCreated_WhenOutboxFails_Rethrows() {
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        outbox.EnqueueAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("outbox failed")));
        var sender = new EmailSender(
            CreateOptions(),
            CreateTemplateSender(),
            CreateSuccessfulTransport(),
            outbox);

        InvalidOperationException exception = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            sender.SendAccountCreatedAsync(
                new AccountCreatedMessage("admin@example.com", "Temp-123", "en", ClientOrigin: null),
                CancellationToken.None));

        Assert.Equal("outbox failed", exception.Message);
    }

    [Theory]
    [InlineData("en-US", "en", "Confirm your email", "If the button doesn't work")]
    [InlineData("ru-RU", "ru", "Подтвердите email", "Если кнопка не работает")]
    public async Task SendEmailVerification_WithAllowedClientOrigin_UsesFallbackAndTenantOrigin(string language, string locale, string subject, string copyLinkHint) {
        ISender templateSender = CreateTemplateSender();
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new EmailSender(
            CreateOptions(allowedFrontendBaseUrls: ["https://tenant.example/"]),
            templateSender,
            CreateSuccessfulTransport(),
            outbox);

        using var cancellation = new CancellationTokenSource();
        await sender.SendEmailVerificationAsync(
            new EmailVerificationMessage(
                "user@example.com",
                "user 1",
                "token/value",
                language,
                "https://TENANT.example/shell"),
            cancellation.Token);

        await templateSender.Received(1).Send(new ResolveEmailTemplateQuery("email_verification", locale), cancellation.Token);
        Assert.Equal("user@example.com", getSent().ToEmail);
        Assert.Equal(subject, getSent().Subject);
        Assert.Contains("https://tenant.example/verify-email?userId=user%201&token=token%2Fvalue", getSent().Body, StringComparison.Ordinal);
        Assert.Contains($"<html lang=\"{locale}\">", getSent().Body, StringComparison.Ordinal);
        Assert.Contains(copyLinkHint, getSent().Body, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("en", "en", "Reset your password", "If the button doesn't work")]
    [InlineData("ru-RU", "ru", "Сброс пароля", "Если кнопка не работает")]
    public async Task SendPasswordReset_UsesTrustedLocalizedContent(string language, string locale, string subject, string copyLinkHint) {
        Dictionary<(string Key, string Locale), EmailTemplateContent> templates = new() {
            [("password_reset", locale)] = new("Custom subject", "", "Custom plain text"),
        };
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new EmailSender(CreateOptions(), CreateTemplateSender(templates), CreateSuccessfulTransport(), outbox);

        await sender.SendPasswordResetAsync(new PasswordResetMessage("user@example.com", "user-1", "token", language), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(subject, getSent().Subject),
            () => Assert.Contains($"<html lang=\"{locale}\">", getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains(copyLinkHint, getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains("https://app.example/reset-password#userId=user-1&token=token", getSent().Body, StringComparison.Ordinal),
            () => Assert.Contains(getSent().AlternateViewBodies, body => body.Contains("https://app.example/reset-password#userId=user-1&token=token", StringComparison.Ordinal)),
            () => Assert.DoesNotContain(getSent().AlternateViewBodies, body => string.Equals(body, "Custom plain text", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task SendPasswordReset_DoesNotLoadEditableTemplate() {
        Dictionary<(string Key, string Locale), EmailTemplateContent> templates = new() {
            [("password_reset", "ru")] = new EmailTemplateContent(
                "Reset {{brand}}",
                "<p>{{brand}} {{link}}</p>",
                "Plain {{brand}} {{link}}"),
        };
        ISender templateSender = CreateTemplateSender(templates);
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new EmailSender(CreateOptions(fromName: "FD"), templateSender, CreateSuccessfulTransport(), outbox);

        await sender.SendPasswordResetAsync(
            new PasswordResetMessage("user@example.com", "user-1", "token", "ru"),
            CancellationToken.None);

        await templateSender.DidNotReceive().Send(Arg.Any<IRequest<EmailTemplateContent?>>(), Arg.Any<CancellationToken>());
        Assert.DoesNotContain("Reset FD", getSent().Subject, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendTestEmail_WithRussianLanguage_SendsRussianSubjectAndPlainText() {
        IEmailTransport transport = CreateCapturingTransport(out Func<SentEmail> getSent);
        var sender = new EmailSender(CreateOptions(), CreateTemplateSender(), transport, CreateNullOutbox());

        await sender.SendTestEmailAsync(new TestEmailMessage("user@example.com", "ru-RU"), CancellationToken.None);

        Assert.Equal("user@example.com", getSent().ToEmail);
        Assert.Contains("FoodDiary", getSent().Subject, StringComparison.Ordinal);
        Assert.Contains("MailRelay", getSent().Body, StringComparison.Ordinal);
        Assert.Contains("<html lang=\"ru\">", getSent().Body, StringComparison.Ordinal);
        Assert.Contains("Если кнопка не работает", getSent().Body, StringComparison.Ordinal);
        Assert.Contains(getSent().AlternateViewBodies, body => body.Contains("MailRelay", StringComparison.Ordinal));
    }

    [Fact]
    public async Task SendTestEmail_WithBlankLanguage_UsesEnglishFallback() {
        IEmailTransport transport = CreateCapturingTransport(out Func<SentEmail> getSent);
        var sender = new EmailSender(CreateOptions(), CreateTemplateSender(), transport, CreateNullOutbox());

        await sender.SendTestEmailAsync(new TestEmailMessage("user@example.com", " "), CancellationToken.None);

        Assert.Equal("FoodDiary test email", getSent().Subject);
        Assert.Contains("main email dispatch path is working", getSent().Body, StringComparison.Ordinal);
        Assert.Contains("<html lang=\"en\">", getSent().Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendTestEmail_WhenTransportFails_Rethrows() {
        var sender = new EmailSender(CreateOptions(), CreateTemplateSender(), CreateThrowingTransport(), CreateNullOutbox());

        InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            sender.SendTestEmailAsync(new TestEmailMessage("user@example.com", "en"), CancellationToken.None));

        Assert.Equal("transport failed", ex.Message);
    }

    [Fact]
    public async Task SendEmailVerification_WhenFrontendBaseUrlMissing_Throws() {
        var sender = new EmailSender(
            CreateOptions(frontendBaseUrl: ""),
            CreateTemplateSender(),
            CreateSuccessfulTransport(),
            CreateNullOutbox());

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            sender.SendEmailVerificationAsync(
                new EmailVerificationMessage("user@example.com", "user", "token", "en"),
                CancellationToken.None));
    }

    [Fact]
    public async Task SendDietologistInvitation_WithFallbackContent_SendsInvitationLink() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new DietologistEmailSender(CreateOptions(), CreateTemplateSender(), outbox);
        var invitationId = Guid.NewGuid();

        await sender.SendDietologistInvitationAsync(
            new DietologistInvitationMessage(
                "dietologist@example.com",
                invitationId,
                "invite token",
                "Alex",
                "Ivanov",
                "en"),
            CancellationToken.None);

        Assert.Equal("dietologist@example.com", getSent().ToEmail);
        Assert.Equal("Invitation to become a dietologist", getSent().Subject);
        Assert.Contains("Alex Ivanov", getSent().Body, StringComparison.Ordinal);
        Assert.Contains($"https://app.example/dietologist-invitations/{invitationId}", getSent().Body, StringComparison.Ordinal);
        Assert.DoesNotContain("token=", getSent().Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitation_WithTemplate_AppliesClientNameToken() {
        Dictionary<(string Key, string Locale), EmailTemplateContent> templates = new() {
            [("dietologist_invitation", "ru")] = new EmailTemplateContent(
                "Invite {{clientName}}",
                "<p>{{clientName}} {{brand}} {{link}}</p>",
                "{{clientName}} {{brand}} {{link}}"),
        };
        ISender templateSender = CreateTemplateSender(templates);
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<SentEmail> getSent);
        var sender = new DietologistEmailSender(CreateOptions(fromName: "FD"), templateSender, outbox);

        await sender.SendDietologistInvitationAsync(
            new DietologistInvitationMessage(
                "dietologist@example.com",
                Guid.NewGuid(),
                "token",
                ClientFirstName: null,
                ClientLastName: null,
                "ru"),
            CancellationToken.None);

        Assert.Equal("Invite A user", getSent().Subject);
        Assert.Contains("<p>A user FD https://app.example/dietologist-invitations/", getSent().Body, StringComparison.Ordinal);
        Assert.Contains(getSent().AlternateViewBodies, body => body.Contains("A user FD https://app.example/dietologist-invitations/", StringComparison.Ordinal));
    }

    [Fact]
    public async Task SendDietologistInvitation_WhenFrontendBaseUrlMissing_Throws() {
        var sender = new DietologistEmailSender(
            CreateOptions(frontendBaseUrl: ""),
            CreateTemplateSender(),
            CreateNullOutbox());

        InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            sender.SendDietologistInvitationAsync(
                new DietologistInvitationMessage(
                    "dietologist@example.com",
                    Guid.NewGuid(),
                    "token",
                    "Alex",
                    "Ivanov",
                    "en"),
                CancellationToken.None));

        Assert.Equal("Email FrontendBaseUrl is not configured.", ex.Message);
    }

    private static EmailOptions CreateOptions(
        string frontendBaseUrl = "https://app.example",
        string fromName = "FoodDiary",
        string[]? allowedFrontendBaseUrls = null) =>
        new() {
            FromAddress = "noreply@example.com",
            FromName = fromName,
            FrontendBaseUrl = frontendBaseUrl,
            AllowedFrontendBaseUrls = allowedFrontendBaseUrls ?? [],
        };

    private static ISender CreateTemplateSender(IReadOnlyDictionary<(string Key, string Locale), EmailTemplateContent>? templates = null) {
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ResolveEmailTemplateQuery>(), Arg.Any<CancellationToken>()).Returns(call => {
            ResolveEmailTemplateQuery query = call.Arg<ResolveEmailTemplateQuery>();
            return Task.FromResult(templates?.GetValueOrDefault((query.Key, query.Locale)));
        });
        return sender;
    }

    private static IEmailTransport CreateCapturingTransport(out Func<SentEmail> getSent) {
        IEmailTransport transport = Substitute.For<IEmailTransport>();
        SentEmail sent = new(
            ToEmail: null,
            Subject: null,
            Body: null,
            AlternateViewBodies: []);
        transport
            .SendAsync(Arg.Do<EmailMessage>(message => {
                List<string> alternateViewBodies = [];
                if (message.TextBody is not null) {
                    alternateViewBodies.Add(message.TextBody);
                }

                alternateViewBodies.Add(message.HtmlBody);
                sent = new SentEmail(
                    ToEmail: message.ToAddresses.Single(),
                    Subject: message.Subject,
                    Body: message.HtmlBody,
                    AlternateViewBodies: alternateViewBodies);
            }), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        getSent = () => sent;
        return transport;
    }

    private static IEmailOutbox CreateCapturingOutbox(out Func<SentEmail> getSent) {
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        SentEmail sent = new(
            ToEmail: null,
            Subject: null,
            Body: null,
            AlternateViewBodies: []);
        outbox
            .EnqueueAsync(Arg.Do<EmailMessage>(message => {
                List<string> alternateViewBodies = [];
                if (message.TextBody is not null) {
                    alternateViewBodies.Add(message.TextBody);
                }

                alternateViewBodies.Add(message.HtmlBody);
                sent = new SentEmail(
                    ToEmail: message.ToAddresses.Single(),
                    Subject: message.Subject,
                    Body: message.HtmlBody,
                    AlternateViewBodies: alternateViewBodies);
            }), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        getSent = () => sent;
        return outbox;
    }

    private static IEmailOutbox CreateNullOutbox() {
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        outbox
            .EnqueueAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        return outbox;
    }

    private static IEmailTransport CreateSuccessfulTransport() {
        IEmailTransport transport = Substitute.For<IEmailTransport>();
        transport
            .SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        return transport;
    }

    private static IEmailTransport CreateThrowingTransport() {
        IEmailTransport transport = Substitute.For<IEmailTransport>();
        transport
            .SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("transport failed")));
        return transport;
    }

    [ExcludeFromCodeCoverage]
    private sealed record SentEmail(
        string? ToEmail,
        string? Subject,
        string? Body,
        IReadOnlyList<string> AlternateViewBodies);
}
