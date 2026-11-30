using FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailMessagePage;
using FluentValidation.Results;

namespace FoodDiary.MailInbox.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class MessagePageValidationTests {
    [Theory]
    [InlineData("report@example.test", true)]
    [InlineData("  report@example.test  ", true)]
    [InlineData("Report <report@example.test>", false)]
    [InlineData("not-an-address", false)]
    public async Task ValidateAsync_ExcludedRecipientsMustBePlainEmailAddresses(string address, bool expected) {
        var validator = new GetInboundMailMessagePageQueryValidator();
        var query = new GetInboundMailMessagePageQuery(Page: 1, Limit: 50, ExcludeRecipients: [address]);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.Equal(expected, result.IsValid);
    }

    [Theory]
    [InlineData(0, 50, false)]
    [InlineData(-1, 50, false)]
    [InlineData(1, 0, false)]
    [InlineData(1, 101, false)]
    [InlineData(1, 50, true)]
    [InlineData(10_000, 100, true)]
    [InlineData(10_001, 50, false)]
    [InlineData(int.MaxValue, 100, false)]
    public async Task ValidateAsync_EnforcesPageAndSizeBounds(int page, int limit, bool expected) {
        var validator = new GetInboundMailMessagePageQueryValidator();
        ValidationResult result = await validator.ValidateAsync(new GetInboundMailMessagePageQuery(page, limit));
        Assert.Equal(expected, result.IsValid);
    }
}
