using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Billing.Application.Commands.SendCancellationConfirmations;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

[ExcludeFromCodeCoverage]
public sealed class SubscriptionCancellationEmailContentTests {
    private static readonly DateTime End = new(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc);
    private static readonly EmailOptions Options = new() { FrontendBaseUrl = "https://fooddiary.example.test" };

    [Theory]
    [InlineData(6, "UTC+02:00", "12:00")]
    [InlineData(12, "UTC+01:00", "11:00")]
    public void Confirmation_RespectsDaylightSaving(int month, string offset, string hour) {
        var end = new DateTime(2026, month, 1, 10, 0, 0, DateTimeKind.Utc);
        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(Options, "en", "Europe/Berlin", end, template: null);

        Assert.Multiple(
            () => Assert.Contains(offset, content.TextBody, StringComparison.Ordinal),
            () => Assert.Contains(hour, content.TextBody, StringComparison.Ordinal));
    }

    [Fact]
    public void InvalidUserZone_FallsBackToExplicitUtc() {
        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(Options, "en", "invalid-zone", End, template: null);

        Assert.Contains("UTC+00:00", content.TextBody, StringComparison.Ordinal);
    }

    [Fact]
    public void NonWholeHourZone_PreservesTheInstantAcrossTheLocalDayBoundary() {
        var end = new DateTime(2026, 12, 1, 22, 30, 0, DateTimeKind.Utc);
        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(Options, "en", "Asia/Kathmandu", end, template: null);

        Assert.Multiple(
            () => Assert.Contains("UTC+05:45", content.TextBody, StringComparison.Ordinal),
            () => Assert.Contains("4:15", content.TextBody, StringComparison.Ordinal),
            () => Assert.Contains("12/2/2026", content.TextBody, StringComparison.Ordinal));
    }

    [Fact]
    public void CompletedAccess_DoesNotPromiseAccessUntilAnotherDate() {
        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(Options, "en", "UTC", accessUntilUtc: null, template: null);

        Assert.Multiple(
            () => Assert.Contains("has ended", content.TextBody, StringComparison.Ordinal),
            () => Assert.DoesNotContain("continues until", content.TextBody, StringComparison.Ordinal));
    }

    [Fact]
    public void EditableTemplate_EscapesHtmlTokensAndKeepsPlainTextReadable() {
        var options = new EmailOptions { FromName = "<Brand & Co>", FrontendBaseUrl = Options.FrontendBaseUrl };
        var template = new EmailTemplateContent("{{brand}}: renewal off",
            "<p>{{brand}}</p>{{accessMessage}} <a href=\"{{feedbackLink}}\">{{feedbackEmail}}</a>",
            "{{brand}} {{accessMessage}} {{subscriptionLink}}");

        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(options, "en", "UTC", End, template);

        Assert.Multiple(
            () => Assert.Contains("&lt;Brand &amp; Co&gt;", content.HtmlBody, StringComparison.Ordinal),
            () => Assert.DoesNotContain("<Brand", content.HtmlBody, StringComparison.Ordinal),
            () => Assert.Contains("<Brand & Co>", content.TextBody, StringComparison.Ordinal),
            () => Assert.Contains("https://fooddiary.example.test/premium", content.TextBody, StringComparison.Ordinal));
    }

    [Fact]
    public void EditableTemplate_PreservesUnknownTokensAndExpandsKnownValues() {
        var template = new EmailTemplateContent("{{brand}} {{custom}}", "{{brand}} {{custom}}", "{{brand}} {{custom}}");

        EmailTemplateContent content = SubscriptionCancellationEmailContent.Render(Options, "en", "UTC", End, template);

        Assert.Multiple(
            () => Assert.Equal("FoodDiary {{custom}}", content.Subject),
            () => Assert.Equal("FoodDiary {{custom}}", content.HtmlBody),
            () => Assert.Equal("FoodDiary {{custom}}", content.TextBody));
    }

    [Theory]
    [InlineData("relative")]
    [InlineData("ftp://example.test")]
    public void InvalidFrontendOrigin_CannotRenderABrokenConfirmation(string origin) {
        var options = new EmailOptions { FrontendBaseUrl = origin };

        Assert.Throws<InvalidOperationException>(() => SubscriptionCancellationEmailContent.Render(options, "en", "UTC", End, template: null));
    }

    [Theory]
    [InlineData(DateTimeKind.Local)]
    [InlineData(DateTimeKind.Unspecified)]
    public void AmbiguousAccessEnd_CannotRenderAnAmbiguousPromise(DateTimeKind kind) {
        var end = DateTime.SpecifyKind(End, kind);

        Assert.Throws<ArgumentException>(() => SubscriptionCancellationEmailContent.Render(Options, "en", "UTC", end, template: null));
    }
}
