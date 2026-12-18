using System.Net;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Services;
using FoodDiary.Email.Contracts.Email.Common;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class DietologistEmailSenderTests {
    private static readonly EmailOptions DefaultOptions = new() {
        FromAddress = "noreply@fooddiary.club",
        FromName = "FoodDiary",
        FrontendBaseUrl = "https://fooddiary.club",
    };

    [Fact]
    public async Task SendDietologistInvitationAsync_SendsEmailToRecipient() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        DietologistInvitationMessage message = CreateMessage("diet@example.com");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Equal(1, getSent().Count);
        Assert.Equal("diet@example.com", getSent().Recipient);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_WithEnglishLocale_HasEnglishSubject() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        DietologistInvitationMessage message = CreateMessage("diet@example.com", language: "en");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Contains("Invitation", getSent().Subject, StringComparison.Ordinal);
        Assert.Contains("<html lang=\"en\">", getSent().HtmlBody, StringComparison.Ordinal);
        Assert.Contains("If the button doesn't work", getSent().HtmlBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_WithRussianLocale_HasRussianSubject() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        DietologistInvitationMessage message = CreateMessage("diet@example.com", language: "ru");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Contains("\u041f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u0435", getSent().Subject, StringComparison.Ordinal);
        Assert.Contains("<html lang=\"ru\">", getSent().HtmlBody, StringComparison.Ordinal);
        Assert.Contains("Если кнопка не работает", getSent().HtmlBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_IncludesInvitationLink() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        var invitationId = Guid.NewGuid();
        var message = new DietologistInvitationMessage(
            "diet@example.com", invitationId, "test-token", "John", "Doe", "en");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Contains(
            $"https://fooddiary.club/dietologist-invitations/{invitationId}",
            getSent().HtmlBody,
            StringComparison.Ordinal);
        Assert.DoesNotContain("token=", getSent().HtmlBody, StringComparison.Ordinal);
        await outbox.Received().EnqueueAsync(Arg.Is<EmailMessage>(email =>
            string.Equals(email.Purpose, IInvitationEmailEligibility.Purpose, StringComparison.Ordinal) &&
            string.Equals(email.CorrelationId, invitationId.ToString("N"), StringComparison.Ordinal)),
            CancellationToken.None);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_IncludesClientName() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        var message = new DietologistInvitationMessage(
            "diet@example.com", Guid.NewGuid(), "token", "\u0410\u043b\u0435\u043a\u0441\u0435\u0439", "\u0418\u0432\u0430\u043d\u043e\u0432", "ru");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Contains("\u0410\u043b\u0435\u043a\u0441\u0435\u0439 \u0418\u0432\u0430\u043d\u043e\u0432", getSent().HtmlBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_WithNullClientName_UsesDefaultName() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        var message = new DietologistInvitationMessage(
            "diet@example.com", Guid.NewGuid(), "token", ClientFirstName: null, ClientLastName: null, "en");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Contains("A user", getSent().HtmlBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_WithNullLanguage_DefaultsToEnglish() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox);
        var message = new DietologistInvitationMessage(
            "diet@example.com", Guid.NewGuid(), "token", "John", ClientLastName: null, Language: null);

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Contains("Invitation", getSent().Subject, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_WithStoredTemplate_UsesTemplateTokens() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        string lastKey = string.Empty;
        string lastLocale = string.Empty;
        IEmailTemplateProvider templateProvider = CreateTemplateProvider(new EmailTemplateContent(
            "Invite {{clientName}} to {{brand}}",
            "<p>{{clientName}}</p><a href=\"{{link}}\">{{brand}}</a>",
            "{{clientName}} {{link}} {{brand}}"),
            key => lastKey = key,
            locale => lastLocale = locale);
        DietologistEmailSender sender = CreateSender(outbox, templateProvider: templateProvider);
        var message = new DietologistInvitationMessage(
            "diet@example.com", Guid.NewGuid(), "token", "John", "Doe", "en");

        await sender.SendDietologistInvitationAsync(message, CancellationToken.None);

        Assert.Equal("dietologist_invitation", lastKey);
        Assert.Equal("en", lastLocale);
        Assert.Equal("Invite John Doe to FoodDiary", getSent().Subject);
        Assert.Contains("John Doe", getSent().HtmlBody, StringComparison.Ordinal);
        Assert.Contains("dietologist-invitations/", getSent().HtmlBody, StringComparison.Ordinal);
    }

    private static DietologistEmailSender CreateSender(
        IEmailOutbox outbox,
        EmailOptions? options = null,
        IEmailTemplateProvider? templateProvider = null) =>
        new(options ?? DefaultOptions, templateProvider ?? CreateTemplateProvider(), outbox);

    [Theory]
    [InlineData(false, "<a href=\"https://attacker.invalid\">Click</a>")]
    [InlineData(true, "<img src=x onerror=alert(1)>")]
    [InlineData(true, "\" autofocus onfocus=alert(1) &")]
    public async Task SendDietologistInvitationAsync_EncodesNamesInHtmlButKeepsPlainText(bool storedTemplate, string name) {
        EmailMessage? captured = null;
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        outbox.EnqueueAsync(Arg.Do<EmailMessage>(message => captured = message), Arg.Any<CancellationToken>()).Returns(Task.CompletedTask);
        IEmailTemplateProvider templates = CreateTemplateProvider(storedTemplate
            ? new EmailTemplateContent("Invite {{clientName}}", "<p title=\"{{clientName}}\">{{clientName}}</p>", "{{clientName}}")
            : null);
        DietologistEmailSender sender = CreateSender(outbox, templateProvider: templates);

        await sender.SendDietologistInvitationAsync(new DietologistInvitationMessage("diet@example.com", Guid.NewGuid(), "token", name, ClientLastName: null, "en"), CancellationToken.None);

        Assert.NotNull(captured);
        Assert.Contains(WebUtility.HtmlEncode(name), captured.HtmlBody, StringComparison.Ordinal);
        Assert.DoesNotContain(name, captured.HtmlBody, StringComparison.Ordinal);
        Assert.Contains(name, captured.TextBody!, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendDietologistInvitationAsync_DoesNotInterpretTokensInsideInsertedValues() {
        IEmailOutbox outbox = CreateCapturingOutbox(out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent);
        DietologistEmailSender sender = CreateSender(outbox, options: new EmailOptions {
            FromAddress = "noreply@fooddiary.club",
            FromName = "{{clientName}}",
            FrontendBaseUrl = "https://fooddiary.club",
        }, templateProvider: CreateTemplateProvider(new EmailTemplateContent("Invite", "<p>{{brand}}</p><p>{{clientName}}</p>", "{{brand}}")));

        await sender.SendDietologistInvitationAsync(CreateMessage("diet@example.com"), CancellationToken.None);

        Assert.Contains("<p>{{clientName}}</p>", getSent().HtmlBody, StringComparison.Ordinal);
        Assert.Contains("<p>Test User</p>", getSent().HtmlBody, StringComparison.Ordinal);
    }

    private static DietologistInvitationMessage CreateMessage(
        string toEmail, string language = "en") =>
        new(toEmail, Guid.NewGuid(), "token-value", "Test", "User", language);

    private static IEmailOutbox CreateCapturingOutbox(
        out Func<(int Count, string Recipient, string Subject, string HtmlBody)> getSent) {
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        (int Count, string Recipient, string Subject, string HtmlBody) sent = (0, string.Empty, string.Empty, string.Empty);
        outbox
            .EnqueueAsync(Arg.Do<EmailMessage>(message => sent = (sent.Count + 1, message.ToAddresses[0], message.Subject, message.HtmlBody)), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        getSent = () => sent;
        return outbox;
    }

    private static IEmailTemplateProvider CreateTemplateProvider(
        EmailTemplateContent? template = null,
        Action<string>? captureKey = null,
        Action<string>? captureLocale = null) {
        IEmailTemplateProvider templateProvider = Substitute.For<IEmailTemplateProvider>();
        templateProvider
            .GetActiveTemplateAsync(
                Arg.Do<string>(key => captureKey?.Invoke(key)),
                Arg.Do<string>(locale => captureLocale?.Invoke(locale)),
                Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(template));
        return templateProvider;
    }
}
