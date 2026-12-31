using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithEmailCode;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestEmailLoginCode;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

public sealed partial class AuthenticationCommandHandlerTests {
    [Fact]
    public async Task ExistingAccountOnly_RequestForUnknownEmailReturnsSuccessWithoutIssuingOrSendingAsync() {
        var target = new UserEmailLoginTargetModel("new@example.test", "ru", UserId: null, SecurityVersion: 0);
        IUserAuthenticationIdentityService users = Substitute.For<IUserAuthenticationIdentityService>();
        IEmailLoginCodeStore codes = Substitute.For<IEmailLoginCodeStore>();
        IEmailSender email = Substitute.For<IEmailSender>();
        users.GetEmailLoginTargetAsync(target.Email, CancellationToken.None).Returns(target);
        IAuthEmailSendLimiter limiter = EmailLimiter();
        var handler = new RequestEmailLoginCodeCommandHandler(users, codes, email, limiter);

        ResultAssert.Success(await handler.Handle(
            new RequestEmailLoginCodeCommand(target.Email, target.Language, ExistingAccountOnly: true), CancellationToken.None));

        Assert.Empty(limiter.ReceivedCalls());
        Assert.Multiple(
            () => Assert.Empty(codes.ReceivedCalls()),
            () => Assert.Empty(email.ReceivedCalls()));
    }

    [Fact]
    public async Task CodeLimit_DoesNotReplaceChallengeOrSendAsync() {
        var target = new UserEmailLoginTargetModel("new@example.test", "ru", UserId: null, SecurityVersion: 0);
        IUserAuthenticationIdentityService users = Substitute.For<IUserAuthenticationIdentityService>();
        IEmailLoginCodeStore codes = Substitute.For<IEmailLoginCodeStore>();
        IEmailSender email = Substitute.For<IEmailSender>();
        IAuthEmailSendLimiter limiter = EmailLimiter(allowed: false);
        users.GetEmailLoginTargetAsync(target.Email, CancellationToken.None).Returns(target);
        var handler = new RequestEmailLoginCodeCommandHandler(users, codes, email, limiter);

        ResultAssert.Success(await handler.Handle(new RequestEmailLoginCodeCommand(target.Email, "ru"), CancellationToken.None));

        await limiter.Received(1).TryAcquireAsync(target.Email, AuthEmailPurpose.EmailLoginCode, CancellationToken.None);
        Assert.Empty(codes.ReceivedCalls());
        Assert.Empty(email.ReceivedCalls());
    }

    [Theory]
    [InlineData(AuthenticationCredentialKind.Browser)]
    [InlineData(AuthenticationCredentialKind.Bearer)]
    public async Task ExistingAccountOnly_RegistrationProofCannotCreateAnAccountAsync(AuthenticationCredentialKind kind) {
        var target = new UserEmailLoginTargetModel("new@example.test", "ru", UserId: null, SecurityVersion: 0);
        var context = new AuthenticationClientContext("email-code", IpAddress: null, UserAgent: null, CredentialKind: kind);
        var command = new LoginWithEmailCodeCommand(target.Email, "000123", context,
            RememberMe: false, ExpectedUserId: null, ExistingAccountOnly: true);
        IUserAuthenticationIdentityService users = Substitute.For<IUserAuthenticationIdentityService>();
        IEmailLoginCodeStore codes = Substitute.For<IEmailLoginCodeStore>();
        IAuthenticationTokenService tokens = Substitute.For<IAuthenticationTokenService>();
        codes.FindActiveAsync(target.Email, CancellationToken.None).Returns(EmailLoginProof.Create(target, command.Code));
        var handler = new LoginWithEmailCodeCommandHandler(codes, users, tokens, new StubDateTimeProvider());

        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None), IdentityErrors.InvalidEmailLoginCode.Code);

        await codes.DidNotReceive().TryConsumeAsync(Arg.Any<EmailLoginProof>(), Arg.Any<CancellationToken>());
        Assert.Multiple(
            () => Assert.Empty(users.ReceivedCalls()),
            () => Assert.Empty(tokens.ReceivedCalls()));
    }

    [Theory]
    [InlineData(AuthenticationCredentialKind.Browser)]
    [InlineData(AuthenticationCredentialKind.Bearer)]
    public async Task ExistingAccountOnly_ConfirmedOwnerSignsInUsingTheOriginalTransportAsync(AuthenticationCredentialKind kind) {
        var clock = new StubDateTimeProvider();
        const string email = "owner@example.test";
        var user = User.Create(email, "hash");
        user.CompleteEmailVerification();
        DateTime now = clock.GetUtcNow().UtcDateTime;
        UserAuthenticationPrincipalModel principal = UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, now);
        var target = new UserEmailLoginTargetModel(email, "ru", user.Id, user.SecurityVersion);
        var context = new AuthenticationClientContext("email-code", IpAddress: null, UserAgent: null, CredentialKind: kind);
        var command = new LoginWithEmailCodeCommand(target.Email, "001234", context,
            RememberMe: true, ExpectedUserId: null, ExistingAccountOnly: true);
        IUserAuthenticationIdentityService users = Substitute.For<IUserAuthenticationIdentityService>();
        IEmailLoginCodeStore codes = Substitute.For<IEmailLoginCodeStore>();
        IAuthenticationTokenService tokens = Substitute.For<IAuthenticationTokenService>();
        var proof = EmailLoginProof.Create(target, command.Code);
        CancellationToken ct = CancellationToken.None;
        codes.FindActiveAsync(target.Email, ct).Returns(proof);
        codes.TryConsumeAsync(proof, ct).Returns(returnThis: true);
        users.AuthenticateEmailCodeAsync(target, now, ct).Returns(Result.Success(principal));
        tokens.IssueFromPrincipalAsync(principal, ct, context, rememberMe: true).Returns(new IssuedAuthenticationTokens("access", "refresh"));
        var handler = new LoginWithEmailCodeCommandHandler(codes, users, tokens, clock);

        if (kind == AuthenticationCredentialKind.Bearer) {
            ResultAssert.Failure(await handler.Handle(command with { ExistingAccountOnly = false }, ct), IdentityErrors.InvalidEmailLoginCode.Code);
            Assert.Empty(codes.ReceivedCalls());
        }
        EmailLoginAttempt attempt = ResultAssert.Success(await handler.Handle(command, ct));

        Assert.Equal(principal.User, Assert.IsType<AuthenticationModel>(attempt.Session).User);
        await tokens.Received(1).IssueFromPrincipalAsync(principal, ct, context, rememberMe: true);
    }
}
