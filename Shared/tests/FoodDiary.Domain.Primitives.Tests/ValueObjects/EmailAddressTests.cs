namespace FoodDiary.Domain.Primitives.Tests.ValueObjects;

[ExcludeFromCodeCoverage]
public sealed class EmailAddressTests {
    [Theory]
    [InlineData("  USER@Example.COM ")]
    [InlineData("  USER@Example.COM  ")]
    public void Create_TrimsAndNormalizesValueAndStringRepresentation(string input) {
        var email = EmailAddress.Create(input);

        Assert.Equal("user@example.com", email.Value);
        Assert.Equal(email.Value, email.ToString());
    }

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    [InlineData("   ")]
    [InlineData("invalid")]
    [InlineData("not-an-email")]
    [InlineData("user@")]
    [InlineData("a@b@c")]
    [InlineData("User <user@example.com>")]
    public void Create_RejectsBlankMalformedOrDisplayNameInput(string input) {
        Assert.Throws<ArgumentException>("value", () => EmailAddress.Create(input));
    }
}
