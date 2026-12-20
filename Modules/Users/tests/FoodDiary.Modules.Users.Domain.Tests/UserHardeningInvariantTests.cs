using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserHardeningInvariantTests {
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void MailboxRecovery_OnlyRetainsFacebookAfterLocalEmailConfirmation(bool confirmed) {
        var user = User.CreateFacebook("mailbox@example.test", "placeholder", "app", "subject");
        if (confirmed) {
            user.CompleteEmailVerification();
        }
        long version = user.SecurityVersion;

        user.CompletePasswordReset("recovered-hash");

        Assert.Equal(confirmed ? "app" : null, user.FacebookAppId);
        Assert.Equal(confirmed ? "subject" : null, user.FacebookSubject);
        Assert.True(user.HasPassword);
        Assert.True(user.SecurityVersion > version);
    }

    [Fact]
    public void FacebookLink_CannotAttachToUnconfirmedAccountOrReplaceAnExistingPair() {
        var user = User.Create("mailbox@example.test", "hash");
        Assert.Throws<InvalidOperationException>(() => user.LinkFacebookIdentity("app", "subject"));
        user.CompleteEmailVerification();
        Assert.Throws<ArgumentException>(() => user.LinkFacebookIdentity("app", " "));
        Assert.Null(user.FacebookAppId);
        user.LinkFacebookIdentity("app", "subject");
        Assert.Throws<InvalidOperationException>(() => user.LinkFacebookIdentity("other", "other"));
        Assert.Equal("app", user.FacebookAppId);
        Assert.Equal("subject", user.FacebookSubject);
    }

    [Fact]
    public void User_BirthDateIsStoredAsUtcDateAndGoogleLinkingIsAtomic() {
        var user = User.Create("user@example.com", "hashed-password");
        var localBirthDate = new DateTime(1990, 5, 12, 18, 30, 0, DateTimeKind.Local);
        user.UpdatePersonalInfo(birthDate: localBirthDate);
        user.LinkGoogleIdentity("issuer", "subject");
        DateTime storedBirthDate = user.BirthDate.GetValueOrDefault();

        Assert.Throws<ArgumentException>(() => user.LinkGoogleIdentity("changed", " "));

        Assert.Multiple(
            () => Assert.True(user.BirthDate.HasValue),
            () => Assert.Equal(DateTimeKind.Utc, storedBirthDate.Kind),
            () => Assert.Equal(localBirthDate.ToUniversalTime().Date, storedBirthDate),
            () => Assert.Equal("issuer", user.GoogleIssuer),
            () => Assert.Equal("subject", user.GoogleSubject));
    }
}
