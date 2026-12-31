using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Login;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Register;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Services;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

public sealed partial class AuthenticationCommandHandlerTests {

    [Fact]
    public async Task RegisterHandler_CreatesUserIssuesTokensAndSendsVerificationEmail() {
        var sender = new StubEmailSender();
        var tokens = new StubAuthenticationTokenService();
        IAuthEmailSendLimiter limiter = EmailLimiter();
        var repository = new StubUserRepository();
        var handler = new RegisterCommandHandler(
            CreateUserAuthenticationRegistrationService(repository),
            sender,
            new StubDateTimeProvider(),
            tokens,
            limiter);

        Result<AuthenticationModel> result = await handler.Handle(
            new RegisterCommand("new@example.com", "secret", "ru", "https://client.test"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("access", result.Value.AccessToken);
        Assert.Equal("refresh", result.Value.RefreshToken);
        Assert.Equal("new@example.com", sender.LastEmailVerification?.ToEmail);
        await limiter.Received(1).TryAcquireAsync("new@example.com", AuthEmailPurpose.EmailVerification, CancellationToken.None);
        Assert.Equal("https://client.test", sender.LastEmailVerification?.ClientOrigin);
        Assert.Null(tokens.LastUser);
        Assert.Equal("ru", tokens.LastPrincipal?.User.Language);
        User registeredUser = Assert.Single(repository.Users);
        Assert.NotNull(registeredUser.EmailConfirmationTokenHash);
    }

    [Fact]
    public async Task RegisterHandler_WhenEmailAlreadyExists_ReturnsConflict() {
        var existingUser = User.Create("taken@example.com", "hashed");
        var repository = new StubUserRepository(existingUser);
        var tokenService = new StubAuthenticationTokenService();
        var handler = new RegisterCommandHandler(
            CreateUserAuthenticationRegistrationService(repository),
            new StubEmailSender(),
            new StubDateTimeProvider(),
            tokenService,
            EmailLimiter());

        Result<AuthenticationModel> result = await handler.Handle(
            new RegisterCommand("taken@example.com", "secret", Language: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Conflict", result.Error.Code);
        Assert.Equal(0, repository.AddCallCount);
        Assert.Null(tokenService.LastUser);
        Assert.Null(tokenService.LastPrincipal);
    }

    [Fact]
    public async Task RegisterHandler_WhenEmailBelongsToDeletedAccount_ReturnsSameConflict() {
        var deletedUser = User.Create("deleted-register@example.com", "hashed");
        deletedUser.DeleteAccount(DateTime.UtcNow);
        var repository = new StubUserRepository(deletedUser);
        var tokenService = new StubAuthenticationTokenService();
        var handler = new RegisterCommandHandler(
            CreateUserAuthenticationRegistrationService(repository),
            new StubEmailSender(),
            new StubDateTimeProvider(),
            tokenService,
            EmailLimiter());

        Result<AuthenticationModel> result = await handler.Handle(
            new RegisterCommand("deleted-register@example.com", "secret", Language: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Conflict", result.Error.Code);
        Assert.Equal(0, repository.AddCallCount);
        Assert.Null(tokenService.LastUser);
        Assert.Null(tokenService.LastPrincipal);
    }

    [Fact]
    public async Task RegisterHandler_WhenVerificationEmailEnqueueFails_Throws() {
        var handler = new RegisterCommandHandler(
            CreateUserAuthenticationRegistrationService(new StubUserRepository()),
            new StubEmailSender(throwOnEmailVerification: true),
            new StubDateTimeProvider(),
            new StubAuthenticationTokenService(),
            EmailLimiter());

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            handler.Handle(
                new RegisterCommand("email-failure@example.com", "secret", Language: null),
                CancellationToken.None));
    }

    [Fact]
    public async Task LoginHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-login@example.com", "secret");
        user.DeleteAccount(DateTime.UtcNow);
        var tokenService = new StubAuthenticationTokenService();
        var handler = new LoginCommandHandler(
            new PasswordAuthenticationService(CreateUserAuthenticationIdentityService(new StubUserRepository(user)), new StubDateTimeProvider(), CreatePasswordLoginThrottle()),
            tokenService);

        Result<AuthenticationModel> result = await handler.Handle(new LoginCommand(Assert.IsType<string>(user.Email), "secret"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Null(tokenService.LastUser);
    }

    [Fact]
    public async Task LoginHandler_WithValidCredentials_IssuesTokens() {
        var user = User.Create("login@example.com", "secret");
        var tokenService = new StubAuthenticationTokenService();
        var handler = new LoginCommandHandler(
            new PasswordAuthenticationService(CreateUserAuthenticationIdentityService(new StubUserRepository(user)), new StubDateTimeProvider(), CreatePasswordLoginThrottle()),
            tokenService);
        var clientContext = new AuthenticationClientContext("password", "203.0.113.10", "test-agent");

        Result<AuthenticationModel> result = await handler.Handle(
            new LoginCommand(Assert.IsType<string>(user.Email), "secret", RememberMe: true, ClientContext: clientContext),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("access", result.Value.AccessToken);
        Assert.Null(tokenService.LastUser);
        Assert.Equal(user.Id, tokenService.LastPrincipal?.UserId);
        Assert.Equal(Assert.IsType<string>(user.Email), tokenService.LastPrincipal?.Email);
        Assert.Same(clientContext, tokenService.LastClientContext);
        Assert.True(tokenService.LastRememberMe);
        Assert.Equal(new StubDateTimeProvider().GetUtcNow().UtcDateTime, user.LastLoginAtUtc);
    }
}
