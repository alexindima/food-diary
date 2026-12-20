using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class FacebookIdentityTests {
    private const string Email = "member@example.test";
    private static readonly UserFacebookAuthenticationModel Identity = new("app-a", "subject", Email, "Ada", "Lovelace");
    private readonly IUserLookupRepository _lookup = Substitute.For<IUserLookupRepository>();
    private readonly IUserWriteRepository _writer = Substitute.For<IUserWriteRepository>();
    private readonly IUserFacebookIdentityRepository _facebook = Substitute.For<IUserFacebookIdentityRepository>();
    private readonly IPasswordHasher _hasher = Substitute.For<IPasswordHasher>();

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Registration_CreatesUnconfirmedPasswordlessAccountAndStagesOnlyPreparedVerification(bool issueToken) {
        using var cancellation = new CancellationTokenSource();
        DateTime now = DateTime.UtcNow;
        _hasher.Hash(Arg.Any<string>()).Returns("inaccessible-hash");
        User? saved = null;
        _writer.AddAsync(Arg.Do<User>(user => saved = user), cancellation.Token).Returns(call => call.Arg<User>());
        UserFacebookAuthenticationModel identity = Identity with {
            Email = " Member@Example.test ",
            EmailVerificationTokenHash = issueToken ? "verification-hash" : null,
            EmailVerificationExpiresAtUtc = issueToken ? now.AddHours(1) : null,
        };

        UserAuthenticationPrincipalModel principal = ResultAssert.Success(
            await CreateService().AuthenticateFacebookAsync(identity, now, cancellation.Token));

        Assert.NotNull(saved);
        Assert.Equal(principal.UserId, saved.Id);
        Assert.Equal(Email, saved.Email);
        Assert.Equal(Identity.AppId, saved.FacebookAppId);
        Assert.Equal(Identity.Subject, saved.FacebookSubject);
        Assert.False(saved.IsEmailConfirmed);
        Assert.False(saved.HasPassword);
        Assert.Equal("inaccessible-hash", saved.Password);
        Assert.Equal(now, saved.LastLoginAtUtc);
        Assert.Equal(Identity.FirstName, saved.FirstName);
        Assert.Equal(Identity.LastName, saved.LastName);
        Assert.Null(saved.GoogleSubject);
        Assert.Null(saved.TelegramUserId);
        Assert.Equal(identity.EmailVerificationTokenHash, saved.EmailConfirmationTokenHash);
        Assert.Equal(identity.EmailVerificationExpiresAtUtc, saved.EmailConfirmationTokenExpiresAtUtc);
        Assert.Equal(issueToken ? new UserEmailVerificationDeliveryModel(saved.Id.Value, Email, saved.Language) : null,
            principal.EmailVerificationDelivery);
        await _lookup.Received(1).GetByEmailIncludingDeletedAsync(Email, cancellation.Token);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("different@example.test")]
    public async Task ReturningSubject_PreservesAccountWithoutUsingTheReportedEmail(string? observedEmail) {
        using var cancellation = new CancellationTokenSource();
        var user = User.CreateFacebook(Email, "hash", Identity.AppId, Identity.Subject);
        _facebook.GetByFacebookIdentityIncludingDeletedAsync(Identity.AppId, Identity.Subject, cancellation.Token).Returns(user);
        DateTime now = DateTime.UtcNow;
        UserAuthenticationPrincipalModel principal = ResultAssert.Success(await CreateService().AuthenticateFacebookAsync(
            Identity with { Email = observedEmail, EmailVerificationTokenHash = "unused", EmailVerificationExpiresAtUtc = now.AddHours(1) },
            now, cancellation.Token));

        Assert.Equal(user.Id, principal.UserId);
        Assert.Equal(Email, principal.Email);
        Assert.False(principal.User.IsEmailConfirmed);
        Assert.Null(principal.EmailVerificationDelivery);
        Assert.Null(user.EmailConfirmationTokenHash);
        Assert.Null(user.FirstName);
        Assert.Equal(now, user.LastLoginAtUtc);
        Assert.Empty(_lookup.ReceivedCalls());
        await _writer.Received(1).UpdateAsync(user, cancellation.Token);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("  ")]
    [InlineData("invalid")]
    public async Task MissingOrInvalidEmail_FailsForNewAccountsAndLinks(string? email) {
        User user = ConfirmedAccount();
        UserAuthenticationIdentityService service = CreateService();
        UserFacebookAuthenticationModel identity = Identity with { Email = email };
        Assert.Equal(UserAuthenticationErrors.FacebookEmailRequired,
            ResultAssert.Failure(await service.AuthenticateFacebookAsync(identity, DateTime.UtcNow)));
        Assert.Equal(UserAuthenticationErrors.FacebookEmailRequired, ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, identity)));
        Assert.Empty(_writer.ReceivedCalls());
    }

    [Theory]
    [InlineData("inactive")]
    [InlineData("deleted")]
    [InlineData("password-change")]
    public async Task BlockedSubject_CannotSignInOrRegisterAnotherAccount(string restriction) {
        User user = ConfirmedAccount();
        user.LinkFacebookIdentity(Identity.AppId, Identity.Subject);
        if (restriction is "inactive") {
            user.Deactivate();
        } else if (restriction is "deleted") {
            user.DeleteAccount(DateTime.UtcNow);
        } else {
            user.RequirePasswordChange();
        }
        _facebook.GetByFacebookIdentityIncludingDeletedAsync(Identity.AppId, Identity.Subject).Returns(user);
        Error error = ResultAssert.Failure(await CreateService().AuthenticateFacebookAsync(Identity, DateTime.UtcNow));
        Assert.Equal(restriction is "deleted" ? UserAuthenticationErrors.AccountDeleted : AuthenticationErrors.InvalidCredentials, error);
        Assert.Empty(_writer.ReceivedCalls());
        Assert.Null(user.LastLoginAtUtc);
    }

    [Fact]
    public async Task ExistingEmail_NeverClaimsAccountEvenWhenSubjectMatchesInAnotherApp() {
        User user = ConfirmedAccount();
        user.LinkFacebookIdentity("app-b", Identity.Subject);
        _lookup.GetByEmailIncludingDeletedAsync(Email).Returns(user);
        Error error = ResultAssert.Failure(await CreateService().AuthenticateFacebookAsync(Identity, DateTime.UtcNow));
        Assert.Equal(UserAuthenticationErrors.FacebookAccountLinkRequired, error);
        Assert.Equal("app-b", user.FacebookAppId);
        Assert.Empty(_writer.ReceivedCalls());
    }

    [Fact]
    public async Task ExplicitLink_RequiresConfirmedMatchingEmailAndNeverReplacesAnotherPair() {
        User user = ConfirmedAccount();
        user.LinkGoogleIdentity("issuer", "google-subject");
        UserAuthenticationIdentityService service = CreateService();
        user.SetEmailConfirmed(isConfirmed: false);
        Assert.Equal(UserAuthenticationErrors.EmailVerificationRequired, ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, Identity)));
        user.CompleteEmailVerification();
        Assert.Equal(UserAuthenticationErrors.FacebookAccountMismatch,
            ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, Identity with { Email = "other@example.test" })));
        Assert.Null(user.FacebookSubject);
        ResultAssert.Success(await service.LinkFacebookAsync(user.Id, Identity with { Email = "MEMBER@EXAMPLE.TEST" }));
        ResultAssert.Success(await service.LinkFacebookAsync(user.Id, Identity));
        Assert.Equal(UserAuthenticationErrors.FacebookAccountMismatch,
            ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, Identity with { AppId = "other" })));
        Assert.Equal(UserAuthenticationErrors.FacebookAccountMismatch,
            ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, Identity with { Subject = "different" })));
        Assert.Equal(Identity.Subject, user.FacebookSubject);
        Assert.Equal(Identity.AppId, user.FacebookAppId);
        Assert.Equal("google-subject", user.GoogleSubject);
        await _writer.Received(1).UpdateAsync(user, CancellationToken.None);
    }

    [Fact]
    public async Task ExplicitLink_RejectsMissingUserAndAnIdentityReservedByDeletedAccount() {
        User user = ConfirmedAccount();
        var other = User.CreateFacebook("other@example.test", "hash", Identity.AppId, Identity.Subject);
        other.MarkDeleted(DateTime.UtcNow);
        _facebook.GetByFacebookIdentityIncludingDeletedAsync(Identity.AppId, Identity.Subject).Returns(other);
        UserAuthenticationIdentityService service = CreateService();
        Assert.Equal(AuthenticationErrors.InvalidToken, ResultAssert.Failure(await service.LinkFacebookAsync(UserId.New(), Identity)));
        Assert.Equal(UserAuthenticationErrors.FacebookAlreadyLinked, ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, Identity)));
        Assert.Null(user.FacebookSubject);
        Assert.Empty(_writer.ReceivedCalls());
    }

    [Fact]
    public async Task MalformedProviderIdentity_CannotReachSubjectLookupOrWrite() {
        User user = ConfirmedAccount();
        UserAuthenticationIdentityService service = CreateService();
        Assert.Equal(AuthenticationErrors.InvalidCredentials,
            ResultAssert.Failure(await service.AuthenticateFacebookAsync(Identity with { Subject = " subject " }, DateTime.UtcNow)));
        Assert.Equal(AuthenticationErrors.InvalidCredentials,
            ResultAssert.Failure(await service.LinkFacebookAsync(user.Id, Identity with { AppId = "" })));
        Assert.Empty(_facebook.ReceivedCalls());
        Assert.Empty(_writer.ReceivedCalls());
    }

    private User ConfirmedAccount() {
        var user = User.Create(Email, "hash");
        user.CompleteEmailVerification();
        _lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        return user;
    }

    private UserAuthenticationIdentityService CreateService() =>
        new(_lookup, _writer, Substitute.For<IUserGoogleIdentityRepository>(), _hasher, Substitute.For<IUserPremiumActivationService>(),
            Substitute.For<IUserCalendarAchievementEvaluationRequest>(), _facebook, Substitute.For<IEmailLoginAccountStore>());
}
