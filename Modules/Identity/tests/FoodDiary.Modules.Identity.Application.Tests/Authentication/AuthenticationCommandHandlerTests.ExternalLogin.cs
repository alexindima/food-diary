using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.GoogleLogin;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkGoogle;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FluentValidation.TestHelper;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

public sealed partial class AuthenticationCommandHandlerTests {
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GoogleReauthenticationRejectsADifferentAccountOrANonAdministrativePrincipal(bool admin) {
        var user = User.Create("google-boundary@example.test", "hash");
        user.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        var notifications = new StubNotificationRepository();
        var tokens = new StubAuthenticationTokenService();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)), notifications,
            new StubNotificationWriter(notifications),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, user.Email!, "Alex", "User", "en")),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(), tokens);
        AuthenticationClientContext? client = admin
            ? new AuthenticationClientContext("google", IpAddress: null, UserAgent: null, CredentialKind: AuthenticationCredentialKind.AdminBrowser)
            : null;

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("credential", ClientContext: client,
            ExpectedUserId: admin ? null : Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result, admin ? "Authentication.AdminSsoForbidden" : "Authentication.ReauthenticationAccountMismatch");
        Assert.Null(tokens.LastPrincipal);
        Assert.Empty(notifications.Notifications);
    }

    private const string GoogleIssuer = "https://accounts.google.com";
    private const string GoogleSubject = "google-subject";
    private const string GoogleBrowserOrigin = "https://app.example.test:8443";

    private sealed class StubGoogleCodeExchange(GoogleIdentityPayload? payload = null) : IGoogleCodeExchange {
        public List<(string Code, string Origin, CancellationToken Token)> Calls { get; } = [];

        public Task<Result<GoogleIdentityPayload>> ExchangeAsync(string code, string origin, CancellationToken cancellationToken) {
            Calls.Add((code, origin, cancellationToken));
            return Task.FromResult(Result.Success(payload ?? throw new InvalidOperationException("Unexpected Google code exchange.")));
        }
    }

    [Fact]
    public async Task GoogleLoginHandler_WithBrowserCode_ExchangesOnceAndIssuesRememberedSessionForLinkedAccount() {
        var user = User.Create("google-linked@example.test", "hash");
        user.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        var payload = new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en");
        var exchange = new StubGoogleCodeExchange(payload);
        var notifications = new StubNotificationRepository();
        var tokens = new StubAuthenticationTokenService();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)), notifications, new StubNotificationWriter(notifications),
            new StubGoogleTokenValidator(payload, validateFailure: true), exchange, new StubDateTimeProvider(), tokens);
        var client = new AuthenticationClientContext("google", IpAddress: null, UserAgent: null, CredentialKind: AuthenticationCredentialKind.Browser);
        var command = new GoogleLoginCommand("browser-code", RememberMe: true, ClientContext: client, AuthorizationCodeOrigin: GoogleBrowserOrigin);
        using var source = new CancellationTokenSource();

        Result<AuthenticationModel> result = await handler.Handle(command, source.Token);

        ResultAssert.Success(result);
        Assert.Equal((command.Credential, GoogleBrowserOrigin, source.Token), Assert.Single(exchange.Calls));
        Assert.Equal(user.Id, tokens.LastPrincipal!.UserId);
        Assert.Equal(client, tokens.LastClientContext);
        Assert.True(tokens.LastRememberMe);
        Assert.Empty(notifications.Notifications);
    }

    [Theory]
    [InlineData(AuthenticationCredentialKind.Browser, "")]
    [InlineData(AuthenticationCredentialKind.Browser, "  ")]
    [InlineData(AuthenticationCredentialKind.Bearer, GoogleBrowserOrigin)]
    [InlineData(AuthenticationCredentialKind.AdminBrowser, GoogleBrowserOrigin)]
    [InlineData(null, GoogleBrowserOrigin)]
    public async Task GoogleLoginHandler_WithoutBrowserOrOrigin_RejectsCodeBeforeExchange(AuthenticationCredentialKind? kind, string origin) {
        var notifications = new StubNotificationRepository();
        var tokens = new StubAuthenticationTokenService();
        var exchange = new StubGoogleCodeExchange();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository()), notifications, new StubNotificationWriter(notifications),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, "google@example.test", "Alex", "User", "en")),
            exchange, new StubDateTimeProvider(), tokens);
        AuthenticationClientContext? client = kind is { } credentialKind
            ? new AuthenticationClientContext("google", IpAddress: null, UserAgent: null, CredentialKind: credentialKind)
            : null;
        var command = new GoogleLoginCommand("browser-code", ClientContext: client, AuthorizationCodeOrigin: origin);

        Result<AuthenticationModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.GoogleInvalidToken");
        Assert.Empty(exchange.Calls);
        Assert.Null(tokens.LastPrincipal);
        Assert.Empty(notifications.Notifications);
    }

    [Fact]
    public async Task GoogleLoginHandler_WhenCredentialValidationFails_ReturnsFailure() {
        var tokenService = new StubAuthenticationTokenService();
        var notificationRepository = new StubNotificationRepository();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository()),
            notificationRepository,
            new StubNotificationWriter(notificationRepository),
            new StubGoogleTokenValidator(
                new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, "google@example.com", "Alex", "User", "en"),
                validateFailure: true),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(),
            tokenService);

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("bad-credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Null(tokenService.LastUser);
    }

    [Fact]
    public async Task GoogleLoginHandler_WithDeletedExistingUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-google@example.com", "secret", hasPassword: false);
        user.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        user.DeleteAccount(DateTime.UtcNow);
        var tokenService = new StubAuthenticationTokenService();
        var notificationRepository = new StubNotificationRepository();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)),
            notificationRepository,
            new StubNotificationWriter(notificationRepository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(),
            tokenService);

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Null(tokenService.LastUser);
        Assert.Empty(notificationRepository.Notifications);
    }

    [Fact]
    public async Task GoogleLoginHandler_WithUnlinkedPasswordAccount_RequiresExplicitLink() {
        var user = User.Create("google-password@example.com", "secret", hasPassword: true);
        var notificationRepository = new StubNotificationRepository();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)),
            notificationRepository,
            new StubNotificationWriter(notificationRepository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(),
            new StubAuthenticationTokenService());

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.GoogleAccountLinkRequired", result.Error.Code);
        Assert.Empty(notificationRepository.Notifications);
    }

    [Fact]
    public async Task GoogleLoginHandler_ForGoogleOnlyAccount_CreatesPasswordSetupNotification() {
        var notificationRepository = new StubNotificationRepository();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository()),
            notificationRepository,
            new StubNotificationWriter(notificationRepository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, "google@example.com", "Alex", "User", "en")),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(),
            new StubAuthenticationTokenService());

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("credential"), CancellationToken.None);

        ResultAssert.Success(result);
        Notification notification = Assert.Single(notificationRepository.Notifications);
        Assert.Equal(NotificationTypes.PasswordSetupSuggested, notification.Type);
        Assert.StartsWith("password-setup:", notification.ReferenceId, StringComparison.Ordinal);
    }

    [Fact]
    public async Task GoogleLoginHandler_DoesNotDuplicatePasswordSetupNotification() {
        var user = User.Create("google@example.com", "secret", hasPassword: false);
        user.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        Notification existingNotification = NotificationFactory.CreatePasswordSetupSuggested(user.Id, $"password-setup:{user.Id.Value}");
        var notificationRepository = new StubNotificationRepository(existingNotification);
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)),
            notificationRepository,
            new StubNotificationWriter(notificationRepository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, "google@example.com", "Alex", "User", "en")),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(),
            new StubAuthenticationTokenService());

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("credential"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(notificationRepository.Notifications);
    }

    [Fact]
    public async Task GoogleLoginHandler_ForLinkedPasswordAccount_DoesNotCreatePasswordSetupNotification() {
        var user = User.Create("linked-google@example.com", "secret", hasPassword: true);
        user.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        var notificationRepository = new StubNotificationRepository();
        var handler = new GoogleLoginCommandHandler(
            CreateUserAuthenticationIdentityService(new StubUserRepository(user)),
            notificationRepository,
            new StubNotificationWriter(notificationRepository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")),
            new StubGoogleCodeExchange(),
            new StubDateTimeProvider(),
            new StubAuthenticationTokenService());

        Result<AuthenticationModel> result = await handler.Handle(new GoogleLoginCommand("credential"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(notificationRepository.Notifications);
    }

    [Fact]
    public async Task LinkGoogleHandler_WithMatchingAuthenticatedAccount_LinksIdentity() {
        var user = User.Create("link-google@example.com", "secret");
        var repository = new StubUserRepository(user);
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")));

        Result<UserModel> result =
            await handler.Handle(new LinkGoogleCommand(user.Id.Value, "credential"), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(GoogleIssuer, user.GoogleIssuer);
        Assert.Equal(GoogleSubject, user.GoogleSubject);
    }

    [Fact]
    public async Task LinkGoogleHandler_WithDifferentEmail_DoesNotLinkIdentity() {
        var user = User.Create("link-google@example.com", "secret");
        var repository = new StubUserRepository(user);
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, "other@example.com", "Alex", "User", "en")));

        Result<UserModel> result =
            await handler.Handle(new LinkGoogleCommand(user.Id.Value, "credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.GoogleAccountEmailMismatch", result.Error.Code);
        Assert.Null(user.GoogleSubject);
    }

    [Fact]
    public async Task LinkGoogleHandler_WhenIdentityBelongsToAnotherUser_ReturnsConflict() {
        var user = User.Create("link-google@example.com", "secret");
        var identityOwner = User.Create("owner@example.com", "secret");
        identityOwner.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        var repository = new StubUserRepository(user, identityOwner);
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")));

        Result<UserModel> result =
            await handler.Handle(new LinkGoogleCommand(user.Id.Value, "credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.GoogleIdentityAlreadyLinked", result.Error.Code);
        Assert.Null(user.GoogleSubject);
    }

    [Fact]
    public async Task LinkGoogleHandler_WhenSameIdentityIsAlreadyLinked_IsIdempotent() {
        var user = User.Create("link-google@example.com", "secret");
        user.LinkGoogleIdentity(GoogleIssuer, GoogleSubject);
        var repository = new StubUserRepository(user);
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")));

        Result<UserModel> result =
            await handler.Handle(new LinkGoogleCommand(user.Id.Value, "credential"), CancellationToken.None);

        ResultAssert.Success(result);
    }

    [Fact]
    public async Task LinkGoogleHandler_WhenDifferentIdentityIsAlreadyLinked_DoesNotReplaceIt() {
        var user = User.Create("link-google@example.com", "secret");
        user.LinkGoogleIdentity(GoogleIssuer, "existing-subject");
        var repository = new StubUserRepository(user);
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(GoogleIssuer, GoogleSubject, Assert.IsType<string>(user.Email), "Alex", "User", "en")));

        Result<UserModel> result =
            await handler.Handle(new LinkGoogleCommand(user.Id.Value, "credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.GoogleIdentityDifferent", result.Error.Code);
        Assert.Equal("existing-subject", user.GoogleSubject);
    }

    [Fact]
    public async Task LinkGoogleHandler_WithEmptyUserId_ReturnsValidationFailure() {
        var repository = new StubUserRepository();
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(
                GoogleIssuer,
                GoogleSubject,
                "user@example.com",
                FirstName: null,
                LastName: null,
                Locale: null)));

        Result<UserModel> result = await handler.Handle(new LinkGoogleCommand(Guid.Empty, "credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task LinkGoogleHandler_WhenCredentialValidationFails_ReturnsFailure() {
        var repository = new StubUserRepository();
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(
                new GoogleIdentityPayload(
                    GoogleIssuer,
                    GoogleSubject,
                    "user@example.com",
                    FirstName: null,
                    LastName: null,
                    Locale: null),
                validateFailure: true));

        Result<UserModel> result = await handler.Handle(new LinkGoogleCommand(Guid.NewGuid(), "bad"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task LinkGoogleHandler_WhenUserAccessFails_ReturnsFailure() {
        var repository = new StubUserRepository();
        var handler = new LinkGoogleCommandHandler(
            CreateUserAuthenticationIdentityService(repository),
            new StubGoogleTokenValidator(new GoogleIdentityPayload(
                GoogleIssuer,
                GoogleSubject,
                "user@example.com",
                FirstName: null,
                LastName: null,
                Locale: null)));

        Result<UserModel> result = await handler.Handle(new LinkGoogleCommand(Guid.NewGuid(), "credential"), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public void LinkGoogleCommandValidator_ValidatesRequiredFields() {
        var validator = new LinkGoogleCommandValidator();

        TestValidationResult<LinkGoogleCommand> invalid = validator.TestValidate(new LinkGoogleCommand(Guid.Empty, ""));
        TestValidationResult<LinkGoogleCommand> valid = validator.TestValidate(new LinkGoogleCommand(Guid.NewGuid(), "credential"));

        invalid.ShouldHaveValidationErrorFor(command => command.UserId).WithErrorCode("Validation.Required");
        invalid.ShouldHaveValidationErrorFor(command => command.Credential).WithErrorCode("Validation.Required");
        valid.ShouldNotHaveAnyValidationErrors();
    }
}
