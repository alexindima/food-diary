using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.FacebookLogin;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkFacebook;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.StartFacebook;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookConfiguration;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetFacebookStatus;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

public sealed partial class AuthenticationCommandHandlerTests {
    private static readonly AuthenticationClientContext FacebookBrowser =
        new("facebook", IpAddress: null, UserAgent: "browser", CredentialKind: AuthenticationCredentialKind.Browser);
    private static readonly FacebookIdentityPayload FacebookProfile = new("123", "456", "person@example.test", "Ada", "Lovelace");

    [Fact]
    public async Task FacebookDisabled_StopsStartLoginAndLinkBeforeCallingMetaAsync() {
        var login = new FacebookLoginFixture();
        login.Provider.IsEnabled.Returns(returnThis: false);
        var link = new LinkFacebookCommandHandler(login.Provider, login.Users);
        var start = new StartFacebookCommandHandler(login.Provider);
        var owner = new UserId(Guid.NewGuid());
        CancellationToken ct = CancellationToken.None;

        ResultAssert.Failure(await start.Handle(new StartFacebookCommand("state"), ct), IdentityErrors.FacebookUnavailable.Code);
        ResultAssert.Failure(await login.Handler.Handle(new FacebookLoginCommand("code", RememberMe: false, FacebookBrowser), ct),
            IdentityErrors.FacebookUnavailable.Code);
        ResultAssert.Failure(await link.Handle(new LinkFacebookCommand(owner, "code"), ct), IdentityErrors.FacebookUnavailable.Code);

        login.Provider.DidNotReceive().GetAuthorizationUrl(Arg.Any<string>());
        await login.Provider.DidNotReceive().ExchangeAsync(Arg.Any<string>(), Arg.Any<CancellationToken>());
        Assert.Empty(login.Users.ReceivedCalls());
        login.AssertNoSessionOrEmail();
    }

    [Theory]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task FacebookConfiguration_ReportsProviderAvailabilityAndOnlyReadsTheCurrentOwnerWhenEnabledAsync(bool enabled, bool linked) {
        IFacebookAuthProvider provider = Substitute.For<IFacebookAuthProvider>();
        IUserAccessTokenSecurityReader users = Substitute.For<IUserAccessTokenSecurityReader>();
        var owner = new UserId(Guid.NewGuid());
        using var source = new CancellationTokenSource();
        provider.IsEnabled.Returns(enabled);
        users.HasFacebookIdentityAsync(owner, source.Token).Returns(linked);
        var configuration = new GetFacebookConfigurationQueryHandler(provider);
        var status = new GetFacebookStatusQueryHandler(provider, users);

        Assert.Equal(enabled, ResultAssert.Success(await configuration.Handle(new GetFacebookConfigurationQuery(), source.Token)));
        Assert.Empty(users.ReceivedCalls());
        Assert.Equal(new FacebookStatusModel(enabled, enabled && linked),
            ResultAssert.Success(await status.Handle(new GetFacebookStatusQuery(owner), source.Token)));
        if (enabled) {
            await users.Received(1).HasFacebookIdentityAsync(owner, source.Token);
        } else {
            Assert.Empty(users.ReceivedCalls());
        }
    }

    [Fact]
    public async Task StartFacebook_RequiresStateAndReturnsTheSameValueUsedInTheAuthorizationUrlAsync() {
        IFacebookAuthProvider provider = Substitute.For<IFacebookAuthProvider>();
        const string state = "private-state";
        const string url = "https://www.facebook.com/v27.0/dialog/oauth?state=private-state";
        provider.IsEnabled.Returns(returnThis: true);
        provider.GetAuthorizationUrl(state).Returns(url);
        var handler = new StartFacebookCommandHandler(provider);

        ResultAssert.Failure(await handler.Handle(new StartFacebookCommand(" "), CancellationToken.None),
            IdentityErrors.InvalidFacebookCredential.Code);
        provider.DidNotReceive().GetAuthorizationUrl(Arg.Any<string>());
        var command = new StartFacebookCommand(state);
        FacebookAuthorizationModel result = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        Assert.Equal(new FacebookAuthorizationModel(url, state), result);
        Assert.DoesNotContain(state, command.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain(state, result.ToString(), StringComparison.Ordinal);
        provider.Received(1).GetAuthorizationUrl(state);
    }

    [Theory]
    [InlineData(AuthenticationCredentialKind.Bearer, "private-code")]
    [InlineData(AuthenticationCredentialKind.Browser, " ")]
    [InlineData(AuthenticationCredentialKind.Browser, null)]
    public async Task FacebookLogin_RequiresBrowserAndCodeBeforeExchangingAsync(AuthenticationCredentialKind kind, string? code) {
        var login = new FacebookLoginFixture();
        var command = new FacebookLoginCommand(code, RememberMe: true, FacebookBrowser with { CredentialKind = kind });
        ResultAssert.Failure(await login.Handler.Handle(command, CancellationToken.None), IdentityErrors.InvalidFacebookCredential.Code);
        await login.Provider.DidNotReceive().ExchangeAsync(Arg.Any<string>(), Arg.Any<CancellationToken>());
        Assert.Empty(login.Users.ReceivedCalls());
        login.AssertNoSessionOrEmail();
    }

    [Fact]
    public async Task FacebookExchangeFailure_StopsBothLoginAndLinkAndKeepsCodesOutOfDiagnosticsAsync() {
        var login = new FacebookLoginFixture();
        var link = new LinkFacebookCommandHandler(login.Provider, login.Users);
        const string code = "private-code";
        using var source = new CancellationTokenSource();
        var loginCommand = new FacebookLoginCommand(code, RememberMe: true, FacebookBrowser);
        var linkCommand = new LinkFacebookCommand(new UserId(Guid.NewGuid()), code);
        login.Provider.ExchangeAsync(code, source.Token).Returns(Result.Failure<FacebookIdentityPayload>(IdentityErrors.FacebookUnavailable));

        ResultAssert.Failure(await login.Handler.Handle(loginCommand, source.Token), IdentityErrors.FacebookUnavailable.Code);
        ResultAssert.Failure(await link.Handle(linkCommand, source.Token), IdentityErrors.FacebookUnavailable.Code);

        Assert.DoesNotContain(code, loginCommand.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain(code, linkCommand.ToString(), StringComparison.Ordinal);
        Assert.Empty(login.Users.ReceivedCalls());
        Assert.Empty(login.Hasher.ReceivedCalls());
        login.AssertNoSessionOrEmail();
    }

    [Fact]
    public async Task FacebookLogin_PropagatesAnAccountLinkConflictWithoutIssuingTokensOrSendingEmailAsync() {
        var login = new FacebookLoginFixture();
        CancellationToken ct = CancellationToken.None;
        login.Provider.ExchangeAsync("code", ct).Returns(Result.Success(FacebookProfile));
        login.Users.AuthenticateFacebookAsync(Arg.Any<UserFacebookAuthenticationModel>(), login.Now, ct)
            .Returns(Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.FacebookAccountLinkRequired));

        Result<AuthenticationModel> result = await login.Handler.Handle(new FacebookLoginCommand("code", RememberMe: false, FacebookBrowser), ct);

        ResultAssert.Failure(result, UserAuthenticationErrors.FacebookAccountLinkRequired.Code);
        login.AssertNoSessionOrEmail();
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task FacebookLogin_IssuesTheBrowserSessionAndSendsOnlyTheRequestedVerificationAsync(bool rememberMe, bool verifyEmail) {
        var login = new FacebookLoginFixture();
        using var source = new CancellationTokenSource();
        CancellationToken ct = source.Token;
        var user = User.Create("owner@example.test", "hash");
        UserAuthenticationPrincipalModel principal = UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, login.Now) with {
            EmailVerificationDelivery = verifyEmail ? new UserEmailVerificationDeliveryModel(user.Id.Value, "owner@example.test", "ru") : null,
        };
        var session = new IssuedBrowserSession("credential", Guid.NewGuid(), login.Now.AddDays(1), rememberMe, ["User"], IsAdmin: false);
        FacebookIdentityPayload profile = verifyEmail ? FacebookProfile : FacebookProfile with { Email = null };
        login.Provider.ExchangeAsync("code", ct).Returns(Result.Success(profile));
        var identity = new UserFacebookAuthenticationModel(profile.AppId, profile.Subject, profile.Email, profile.FirstName, profile.LastName,
            "verification-hash", login.Now.AddHours(24));
        login.Users.AuthenticateFacebookAsync(identity, login.Now, ct).Returns(Result.Success(principal));
        login.Tokens.IssueFromPrincipalAsync(principal, ct, FacebookBrowser, rememberMe)
            .Returns(new IssuedAuthenticationTokens("access", "refresh", session));

        AuthenticationModel result = ResultAssert.Success(
            await login.Handler.Handle(new FacebookLoginCommand("code", rememberMe, FacebookBrowser), ct));

        Assert.Equal(new AuthenticationModel("access", "refresh", principal.User, session), result);
        await login.Tokens.Received(1).IssueFromPrincipalAsync(principal, ct, FacebookBrowser, rememberMe);
        if (verifyEmail) {
            await login.Limiter.Received(1).TryAcquireAsync("owner@example.test", AuthEmailPurpose.EmailVerification, ct);
            Assert.False(string.IsNullOrWhiteSpace(login.VerificationToken));
            await login.Email.Received(1).SendEmailVerificationAsync(
                new EmailVerificationMessage("owner@example.test", user.Id.Value.ToString("D"), login.VerificationToken, "ru"), ct);
            Assert.Single(login.Email.ReceivedCalls());
        } else {
            Assert.Empty(login.Email.ReceivedCalls());
        }
    }

    [Fact]
    public async Task LinkFacebook_ValidatesOwnerAndCodeBeforeExchangingAsync() {
        var login = new FacebookLoginFixture();
        var handler = new LinkFacebookCommandHandler(login.Provider, login.Users);
        var owner = new UserId(Guid.NewGuid());
        ResultAssert.Failure(await handler.Handle(new LinkFacebookCommand(default, "code"), CancellationToken.None),
            IdentityErrors.InvalidFacebookCredential.Code);
        ResultAssert.Failure(await handler.Handle(new LinkFacebookCommand(owner, " "), CancellationToken.None),
            IdentityErrors.InvalidFacebookCredential.Code);
        await login.Provider.DidNotReceive().ExchangeAsync(Arg.Any<string>(), Arg.Any<CancellationToken>());
        Assert.Empty(login.Users.ReceivedCalls());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task LinkFacebook_UsesTheCurrentOwnerAndPreservesTheAccountDecisionAsync(bool alreadyLinked) {
        var login = new FacebookLoginFixture();
        using var source = new CancellationTokenSource();
        var user = User.Create("person@example.test", "hash");
        UserModel linked = UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, login.Now).User;
        var identity = new UserFacebookAuthenticationModel("123", "456", "person@example.test", "Ada", "Lovelace");
        login.Provider.ExchangeAsync("code", source.Token).Returns(Result.Success(FacebookProfile));
        login.Users.LinkFacebookAsync(user.Id, identity, source.Token).Returns(alreadyLinked
            ? Result.Failure<UserModel>(UserAuthenticationErrors.FacebookAlreadyLinked)
            : Result.Success(linked));
        var handler = new LinkFacebookCommandHandler(login.Provider, login.Users);

        Result<UserModel> result = await handler.Handle(new LinkFacebookCommand(user.Id, "code"), source.Token);
        if (alreadyLinked) {
            ResultAssert.Failure(result, UserAuthenticationErrors.FacebookAlreadyLinked.Code);
        } else {
            Assert.Same(linked, ResultAssert.Success(result));
        }
        await login.Users.Received(1).LinkFacebookAsync(user.Id, identity, source.Token);
        Assert.Single(login.Users.ReceivedCalls());
    }

    [ExcludeFromCodeCoverage]
    private sealed class FacebookLoginFixture {
        private readonly StubDateTimeProvider _clock = new();
        public IFacebookAuthProvider Provider { get; } = Substitute.For<IFacebookAuthProvider>();
        public IUserAuthenticationIdentityService Users { get; } = Substitute.For<IUserAuthenticationIdentityService>();
        public IPasswordHasher Hasher { get; } = Substitute.For<IPasswordHasher>();
        public IEmailSender Email { get; } = Substitute.For<IEmailSender>();
        public IAuthEmailSendLimiter Limiter { get; } = EmailLimiter();
        public IAuthenticationTokenService Tokens { get; } = Substitute.For<IAuthenticationTokenService>();
        public DateTime Now => _clock.GetUtcNow().UtcDateTime;
        public FacebookLoginCommandHandler Handler { get; }
        public string VerificationToken { get; private set; } = string.Empty;

        public FacebookLoginFixture() {
            Provider.IsEnabled.Returns(returnThis: true);
            Hasher.Hash(Arg.Do<string>(token => VerificationToken = token)).Returns("verification-hash");
            Handler = new FacebookLoginCommandHandler(Provider, Users, Hasher, Email, _clock, Tokens, Limiter);
        }

        public void AssertNoSessionOrEmail() {
            Assert.Empty(Tokens.ReceivedCalls());
            Assert.Empty(Email.ReceivedCalls());
        }
    }
}
