using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public sealed class EmailLoginCodeSenderTests {
    [Theory]
    [InlineData("ru-RU", "ru", 10, "Код для входа в Food Diary", "10 мин. с момента запроса", "Если вы не запрашивали вход")]
    [InlineData("en-US", "en", 5, "Your Food Diary sign-in code", "5 minutes after your request", "If you didn't request it")]
    [InlineData(null, "en", 1, "Your Food Diary sign-in code", "1 minute after your request", "If you didn't request it")]
    public async Task SendEmailLoginCode_QueuesTrustedLocalizedContentOnly(
        string? language, string locale, int minutes, string subject, string lifetime, string warning) {
        ISender templates = Substitute.For<ISender>();
        IEmailTransport transport = Substitute.For<IEmailTransport>();
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        EmailMessage? queued = null;
        using var cancellation = new CancellationTokenSource();
        outbox.EnqueueAsync(Arg.Do<EmailMessage>(message => queued = message), cancellation.Token).Returns(Task.CompletedTask);
        var sender = new EmailSender(new EmailOptions { FromAddress = "noreply@example.test" }, templates, transport, outbox);
        var request = new EmailLoginCodeMessage("user@example.test", "000018", language, minutes, Guid.NewGuid());

        await sender.SendEmailLoginCodeAsync(request, cancellation.Token);

        await outbox.Received(1).EnqueueAsync(Arg.Any<EmailMessage>(), cancellation.Token);
        Assert.Empty(templates.ReceivedCalls());
        await transport.DidNotReceiveWithAnyArgs().SendAsync(default!, default);
        EmailMessage mail = Assert.IsType<EmailMessage>(queued);
        string text = Assert.IsType<string>(mail.TextBody);
        Assert.Multiple(
            () => Assert.Equal("email_login_code", mail.Purpose),
            () => Assert.Equal(request.DeliveryId.ToString("N"), mail.CorrelationId),
            () => Assert.Equal(request.Email, Assert.Single(mail.ToAddresses)),
            () => Assert.Equal(subject, mail.Subject),
            () => Assert.DoesNotContain(request.Code, request.ToString(), StringComparison.Ordinal),
            () => Assert.Contains($"<html lang=\"{locale}\">", mail.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains($">{request.Code}<", mail.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains(lifetime, mail.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains(warning, mail.HtmlBody, StringComparison.Ordinal),
            () => Assert.DoesNotContain("href=", mail.HtmlBody, StringComparison.OrdinalIgnoreCase),
            () => Assert.DoesNotContain("src=", mail.HtmlBody, StringComparison.OrdinalIgnoreCase),
            () => Assert.DoesNotContain("url(", mail.HtmlBody, StringComparison.OrdinalIgnoreCase),
            () => Assert.Contains($"\n{request.Code}\n", text, StringComparison.Ordinal),
            () => Assert.Contains(lifetime, text, StringComparison.Ordinal),
            () => Assert.Contains(warning, text, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("")]
    [InlineData("<img>")]
    [InlineData("12345\n")]
    public async Task SendEmailLoginCode_RejectsNonNumericContentBeforeQueueing(string code) {
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        var sender = new EmailSender(new EmailOptions(), Substitute.For<ISender>(), Substitute.For<IEmailTransport>(), outbox);

        await Assert.ThrowsAsync<ArgumentException>(() => sender.SendEmailLoginCodeAsync(
            new EmailLoginCodeMessage("user@example.test", code, "en", 10, Guid.NewGuid()), CancellationToken.None));

        await outbox.DidNotReceiveWithAnyArgs().EnqueueAsync(default!, default);
    }

    [Fact]
    public async Task SendEmailLoginCode_PropagatesOutboxFailure() {
        IEmailOutbox outbox = Substitute.For<IEmailOutbox>();
        outbox.EnqueueAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new InvalidOperationException("enqueue failed")));
        var sender = new EmailSender(new EmailOptions(), Substitute.For<ISender>(), Substitute.For<IEmailTransport>(), outbox);

        await Assert.ThrowsAsync<InvalidOperationException>(() => sender.SendEmailLoginCodeAsync(
            new EmailLoginCodeMessage("user@example.test", "049182", "en", 10, Guid.NewGuid()), CancellationToken.None));
    }
}
