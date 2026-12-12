using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class TelegramIdentityRecoveryTests {
    [Fact]
    public async Task RelinkingAfterMailboxConfirmation_UpgradesRecoveryTrustOnceWithoutChangingTheIdentityOrSecurityVersion() {
        var user = User.Create("recovery-relink@example.test", "hash");
        user.LinkTelegram(123);
        Assert.False(user.TelegramLinkVerifiedForRecovery);
        user.CompleteEmailVerification();
        long securityVersion = user.SecurityVersion;
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        using var cancellation = new CancellationTokenSource();
        lookup.GetByIdAsync(user.Id, cancellation.Token).Returns(user);
        var service = new UserAuthenticationIdentityService(lookup, writer, Substitute.For<IUserGoogleIdentityRepository>(), Substitute.For<IPasswordHasher>(), Substitute.For<IUserPremiumActivationService>());

        UserModel first = ResultAssert.Success(await service.LinkTelegramAsync(user.Id, 123, cancellation.Token));
        UserModel repeated = ResultAssert.Success(await service.LinkTelegramAsync(user.Id, 123, cancellation.Token));

        Assert.Multiple(
            () => Assert.True(user.TelegramLinkVerifiedForRecovery),
            () => Assert.Equal(123, user.TelegramUserId),
            () => Assert.Equal(securityVersion, user.SecurityVersion),
            () => Assert.True(first.HasTelegramIdentity),
            () => Assert.Equal(first, repeated));
        await writer.Received(1).UpdateAsync(user, cancellation.Token);
        await lookup.DidNotReceive().GetByTelegramUserIdIncludingDeletedAsync(Arg.Any<long>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task LinkTelegram_MissingUserCannotClaimAnIdentityOrWrite() {
        var user = UserId.New();
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        using var cancellation = new CancellationTokenSource();
        var service = new UserAuthenticationIdentityService(lookup, writer, Substitute.For<IUserGoogleIdentityRepository>(), Substitute.For<IPasswordHasher>(), Substitute.For<IUserPremiumActivationService>());

        Error error = ResultAssert.Failure(await service.LinkTelegramAsync(user, 123, cancellation.Token));

        Assert.Equal("Authentication.InvalidToken", error.Code);
        Assert.Empty(writer.ReceivedCalls());
        await lookup.Received(1).GetByIdAsync(user, cancellation.Token);
        Assert.Single(lookup.ReceivedCalls());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task EmailAccount_CannotLinkTelegramBeforeMailboxConfirmation(bool confirmed) {
        var user = User.Create("mailbox@example.com", "hash");
        user.SetEmailConfirmed(confirmed);
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        var service = new UserAuthenticationIdentityService(lookup, writer, Substitute.For<IUserGoogleIdentityRepository>(), Substitute.For<IPasswordHasher>(), Substitute.For<IUserPremiumActivationService>());

        Result<UserModel> result = await service.LinkTelegramAsync(user.Id, 123, CancellationToken.None);

        Assert.Equal(confirmed, result.IsSuccess);
        Assert.Equal(confirmed ? 123L : (long?)null, user.TelegramUserId);
        await writer.Received(confirmed ? 1 : 0).UpdateAsync(user, Arg.Any<CancellationToken>());
        if (!confirmed) { Assert.Equal("Authentication.EmailVerificationRequired", result.Error.Code); }
    }

    [Fact]
    public async Task TelegramFirstAccount_SameIdentityRemainsIdempotent() {
        var user = User.CreateTelegram(123, "hash");
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        var service = new UserAuthenticationIdentityService(lookup, writer, Substitute.For<IUserGoogleIdentityRepository>(), Substitute.For<IPasswordHasher>(), Substitute.For<IUserPremiumActivationService>());
        ResultAssert.Success(await service.LinkTelegramAsync(user.Id, 123, CancellationToken.None));
        Assert.Empty(writer.ReceivedCalls());
    }

    [Fact]
    public void CorruptSystemTimeZone_IsRejectedAfterTrimmingInput() {
        string? requested = null;
        bool valid = UserTimeZoneInput.IsValid(" Asia/Tbilisi ", id => {
            requested = id;
            throw new InvalidTimeZoneException("Corrupt system rules.");
        });
        Assert.False(valid);
        Assert.Equal("Asia/Tbilisi", requested);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task LinkGoogle_PasswordlessAccountClaimsOnlyAnAvailableVerifiedEmail(bool emailTaken) {
        var user = User.CreateTelegram(123, "hash");
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        if (emailTaken) {
            lookup.GetByEmailIncludingDeletedAsync("google@example.com", Arg.Any<CancellationToken>()).Returns(User.Create("google@example.com", "hash"));
        }
        var service = new UserAuthenticationIdentityService(lookup, writer, Substitute.For<IUserGoogleIdentityRepository>(), Substitute.For<IPasswordHasher>(), Substitute.For<IUserPremiumActivationService>());

        Result<UserModel> result = await service.LinkGoogleAsync(user.Id, "google@example.com", "https://accounts.google.com", "subject", CancellationToken.None);

        Assert.Equal(!emailTaken, result.IsSuccess);
        if (emailTaken) {
            Assert.Equal("User.EmailAlreadyExists", result.Error.Code);
            Assert.Null(user.Email);
            Assert.Null(user.GoogleSubject);
        } else {
            Assert.Equal("google@example.com", user.Email);
            Assert.True(user.IsEmailConfirmed);
            Assert.Equal("subject", user.GoogleSubject);
            Assert.False(user.HasPassword);
        }
        await writer.Received(emailTaken ? 0 : 1).UpdateAsync(user, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task PasswordlessAccount_RequiresEmailBeforeRequestingVerificationAndCannotReplaceTelegram() {
        var user = User.CreateTelegram(123, "hash");
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        var service = new UserAuthenticationIdentityService(lookup, writer, Substitute.For<IUserGoogleIdentityRepository>(), Substitute.For<IPasswordHasher>(), Substitute.For<IUserPremiumActivationService>());
        DateTime now = DateTime.UtcNow;

        Result<UserEmailVerificationDeliveryModel?> email = await service.IssueEmailVerificationAsync(user.Id, "hash", now.AddHours(1), now, TimeSpan.FromMinutes(1), CancellationToken.None);
        Result<UserModel> telegram = await service.LinkTelegramAsync(user.Id, 456, CancellationToken.None);

        Assert.Equal("User.EmailRequired", email.Error.Code);
        Assert.Equal("User.TelegramIdentityDifferent", telegram.Error.Code);
        Assert.Empty(writer.ReceivedCalls());
        Assert.Equal(123, user.TelegramUserId);
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("", false)]
    [InlineData(" ", false)]
    [InlineData("Invalid/Zone", false)]
    [InlineData("Asia/Tbilisi", true)]
    [InlineData(" UTC ", true)]
    public void TimeZoneInput_ValidatesOptionalIanaValue(string? zone, bool valid) => Assert.Equal(valid, UserTimeZoneInput.IsValid(zone));

    [Fact]
    public void TimeZoneInput_RejectsOversizedValue() => Assert.False(UserTimeZoneInput.IsValid(new string('x', 101)));
}
