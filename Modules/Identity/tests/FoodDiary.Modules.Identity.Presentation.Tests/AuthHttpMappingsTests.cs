using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Mappings;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.AdminSsoExchange;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.ConfirmPasswordReset;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.GoogleLogin;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkTelegram;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkGoogle;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Login;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithEmailCode;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RefreshToken;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Register;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestEmailLoginCode;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestPasswordReset;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.ResendEmailVerification;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RestoreAccount;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramBotAuth;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramLoginWidget;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramVerify;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.VerifyEmail;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Modules.Identity.Presentation.Security;
using Microsoft.AspNetCore.Http;
using System.Net;

namespace FoodDiary.Modules.Identity.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class AuthHttpMappingsTests {
    [Theory]
    [InlineData("web", false, false, AuthenticationCredentialKind.Browser)]
    [InlineData("web", true, true, AuthenticationCredentialKind.Browser)]
    [InlineData("telegram", false, true, AuthenticationCredentialKind.Bearer)]
    [InlineData("telegram", true, true, AuthenticationCredentialKind.Bearer)]
    public void EmailCodeMapping_RequiresExplicitOptInForMiniAppLoginAndNeverSendsRegistrationCodesThere(
        string client, bool existingOnly, bool restrictRequest, AuthenticationCredentialKind kind) {
        HttpContext context = CreateHttpContext("203.0.113.10", "user-agent");
        context.Request.Headers[BrowserSessionCookieService.ClientHeader] = client;
        const string email = "owner@example.test";

        RequestEmailLoginCodeCommand send = new RequestEmailLoginCodeHttpRequest(email, "en", existingOnly).ToCommand(context);
        LoginWithEmailCodeCommand login = new EmailCodeLoginHttpRequest(email, "001234", ExistingAccountOnly: existingOnly).ToCommand(context);

        Assert.Multiple(
            () => Assert.Equal(restrictRequest, send.ExistingAccountOnly),
            () => Assert.Equal(existingOnly, login.ExistingAccountOnly),
            () => Assert.Equal(kind, login.ClientContext.CredentialKind),
            () => Assert.Equal("email-code", login.ClientContext.AuthProvider));
    }

    [Fact]
    public void LoginMapping_PassesExistingBrowserCookieButAdminSsoLeavesMainSessionAlone() {
        HttpContext context = CreateHttpContext("203.0.113.10", "same-browser");
        context.Request.Headers.Cookie = $"{RefreshTokenCookieService.CookieName}=existing-refresh-token";

        LoginCommand login = new LoginHttpRequest("user@example.com", "password").ToCommand(context);
        GoogleLoginCommand google = new GoogleLoginHttpRequest("credential").ToCommand(context);
        AdminSsoExchangeCommand admin = new AdminSsoExchangeHttpRequest("code").ToCommand(context);

        Assert.Multiple(
            () => Assert.Equal("existing-refresh-token", login.ClientContext!.ExistingRefreshToken),
            () => Assert.Equal("existing-refresh-token", google.ClientContext!.ExistingRefreshToken),
            () => Assert.Null(admin.ClientContext!.ExistingRefreshToken),
            () => Assert.DoesNotContain("existing-refresh-token", login.ClientContext!.ToString(), StringComparison.Ordinal),
            () => Assert.DoesNotContain("existing-refresh-token", JsonSerializer.Serialize(login.ClientContext), StringComparison.Ordinal));
    }

    [Fact]
    public void RegisterRequest_ToCommand_MapsAllFields() {
        var request = new RegisterHttpRequest(
            Email: "alex@example.com",
            Password: "P@ssw0rd!",
            Language: "ru",
            ClientOrigin: "https://Ð´Ð½ÐµÐ²Ð½Ð¸ÐºÐµÐ´Ñ‹.Ñ€Ñ„");

        RegisterCommand command = request.ToCommand();

        Assert.Equal(request.Email, command.Email);
        Assert.Equal(request.Password, command.Password);
        Assert.Equal(request.Language, command.Language);
        Assert.Equal(request.ClientOrigin, command.ClientOrigin);
    }

    [Fact]
    public void RegisterRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new RegisterHttpRequest(
            Email: "alex@example.com",
            Password: "P@ssw0rd!",
            Language: "ru",
            ClientOrigin: "https://fooddiary.club");
        HttpContext httpContext = CreateHttpContext("203.0.113.10", "FoodDiaryTest/1.0");

        RegisterCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.Email, command.Email);
        Assert.Equal("password-register", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.10", command.ClientContext.IpAddress);
        Assert.Equal("FoodDiaryTest/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void RestoreAccountRequest_ToCommand_MapsAllFields() {
        var request = new RestoreAccountHttpRequest("alex@example.com", "P@ssw0rd!");

        RestoreAccountCommand command = request.ToCommand();

        Assert.Equal(request.Email, command.Email);
        Assert.Equal(request.Password, command.Password);
    }

    [Fact]
    public void RestoreAccountRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new RestoreAccountHttpRequest("alex@example.com", "P@ssw0rd!");
        HttpContext httpContext = CreateHttpContext("203.0.113.11", "RestoreAgent/1.0");

        RestoreAccountCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.Email, command.Email);
        Assert.Equal("password-restore", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.11", command.ClientContext.IpAddress);
        Assert.Equal("RestoreAgent/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void LoginRequest_ToCommand_MapsAllFields() {
        var request = new LoginHttpRequest("alex@example.com", "P@ssw0rd!");

        LoginCommand command = request.ToCommand();

        Assert.Equal(request.Email, command.Email);
        Assert.Equal(request.Password, command.Password);
    }

    [Fact]
    public void LoginRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new LoginHttpRequest("alex@example.com", "P@ssw0rd!");
        HttpContext httpContext = CreateHttpContext("203.0.113.12", "LoginAgent/1.0");

        LoginCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.Email, command.Email);
        Assert.Equal("password", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.12", command.ClientContext.IpAddress);
        Assert.Equal("LoginAgent/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void GoogleLoginRequest_ToCommand_MapsCredential() {
        var request = new GoogleLoginHttpRequest("google-credential");

        GoogleLoginCommand command = request.ToCommand();

        Assert.Equal(request.Credential, command.Credential);
        Assert.Null(command.AuthorizationCodeOrigin);
    }

    [Fact]
    public void GoogleLoginRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new GoogleLoginHttpRequest("google-credential");
        HttpContext httpContext = CreateHttpContext("203.0.113.13", "GoogleAgent/1.0");
        httpContext.Request.Headers[BrowserSessionCookieService.ClientHeader] = "web";
        httpContext.Request.Headers.Origin = "https://app.example.test";

        GoogleLoginCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.Credential, command.Credential);
        Assert.Null(command.AuthorizationCodeOrigin);
        Assert.Equal("google", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.13", command.ClientContext.IpAddress);
        Assert.Equal("GoogleAgent/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void GoogleLoginRequest_WithWebAuthorizationCode_MapsExactRequestOriginOnlyForBrowserLogin() {
        const string origin = "https://app.example.test:8443";
        var request = new GoogleLoginHttpRequest("browser-code", RememberMe: true, ExpectedUserId: Guid.NewGuid(), AuthorizationCode: true);
        HttpContext context = CreateHttpContext("203.0.113.13", "GoogleAgent/1.0");
        context.Request.Headers[BrowserSessionCookieService.ClientHeader] = "web";
        context.Request.Headers.Origin = origin;

        GoogleLoginCommand command = request.ToCommand(context);

        Assert.Equal(request.Credential, command.Credential);
        Assert.Equal(request.ExpectedUserId, command.ExpectedUserId);
        Assert.True(command.RememberMe);
        Assert.Equal(AuthenticationCredentialKind.Browser, command.ClientContext!.CredentialKind);
        Assert.Equal(origin, command.AuthorizationCodeOrigin);
        Assert.Equal(string.Empty, request.ToCommand().AuthorizationCodeOrigin);
        Assert.Equal(string.Empty, request.ToAdminCommand(context).AuthorizationCodeOrigin);
    }

    [Theory]
    [InlineData("web", null)]
    [InlineData(null, "https://app.example.test")]
    [InlineData("admin", "https://app.example.test")]
    [InlineData("telegram", "https://app.example.test")]
    public void GoogleLoginRequest_WithoutWebClientAndOrigin_KeepsCodeDistinctFromIdToken(string? client, string? origin) {
        var request = new GoogleLoginHttpRequest("browser-code", AuthorizationCode: true);
        HttpContext context = CreateHttpContext("203.0.113.13", "GoogleAgent/1.0");
        if (client is not null) {
            context.Request.Headers[BrowserSessionCookieService.ClientHeader] = client;
        }
        if (origin is not null) {
            context.Request.Headers.Origin = origin;
        }

        GoogleLoginCommand command = request.ToCommand(context);

        Assert.Equal(string.Empty, command.AuthorizationCodeOrigin);
    }

    [Fact]
    public void GoogleLoginRequest_ToLinkCommand_MapsUserIdAndCredential() {
        var userId = Guid.NewGuid();
        var request = new GoogleLoginHttpRequest("google-credential");

        LinkGoogleCommand command = request.ToLinkCommand(userId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(request.Credential, command.Credential);
    }

    [Fact]
    public void RefreshTokenRequest_ToCommand_MapsRefreshToken() {
        var request = new RefreshTokenHttpRequest("refresh-token");

        RefreshTokenCommand command = request.ToCommand();

        Assert.Equal(request.RefreshToken, command.RefreshToken);
    }

    [Fact]
    public void TelegramAuthRequest_ToCommand_MapsInitData() {
        var request = new TelegramAuthHttpRequest(InitData: "query_id=123&hash=abc");

        TelegramVerifyCommand command = request.ToCommand();

        Assert.Equal(request.InitData, command.InitData);
    }

    [Fact]
    public void TelegramAuthRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new TelegramAuthHttpRequest(InitData: "query_id=123&hash=abc");
        HttpContext httpContext = CreateHttpContext("203.0.113.14", "TelegramMiniApp/1.0");

        TelegramVerifyCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.InitData, command.InitData);
        Assert.Equal("telegram-mini-app", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.14", command.ClientContext.IpAddress);
        Assert.Equal("TelegramMiniApp/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void TelegramAuthRequest_ToLinkCommand_MapsUserIdAndInitData() {
        var userId = Guid.NewGuid();
        var request = new TelegramAuthHttpRequest(InitData: "query_id=123&hash=abc");

        LinkTelegramCommand command = request.ToLinkCommand(userId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(request.InitData, command.InitData);
    }

    [Fact]
    public void TelegramLoginWidgetRequest_ToCommand_MapsAllFields() {
        var request = new TelegramLoginWidgetHttpRequest(
            Id: 42,
            AuthDate: 1_717_171_717,
            Hash: "hash-value",
            Username: "alex",
            FirstName: "Alex",
            LastName: "Doe",
            PhotoUrl: "https://cdn.example/avatar.png");

        TelegramLoginWidgetCommand command = request.ToCommand();

        Assert.Equal(request.Id, command.Id);
        Assert.Equal(request.AuthDate, command.AuthDate);
        Assert.Equal(request.Hash, command.Hash);
        Assert.Equal(request.Username, command.Username);
        Assert.Equal(request.FirstName, command.FirstName);
        Assert.Equal(request.LastName, command.LastName);
        Assert.Equal(request.PhotoUrl, command.PhotoUrl);
    }

    [Fact]
    public void TelegramLoginWidgetRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new TelegramLoginWidgetHttpRequest(
            Id: 42,
            AuthDate: 1_717_171_717,
            Hash: "hash-value",
            Username: "alex",
            FirstName: "Alex",
            LastName: "Doe",
            PhotoUrl: "https://cdn.example/avatar.png");
        HttpContext httpContext = CreateHttpContext("203.0.113.15", "TelegramWidget/1.0");

        TelegramLoginWidgetCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.Id, command.Id);
        Assert.Equal("telegram-login-widget", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.15", command.ClientContext.IpAddress);
        Assert.Equal("TelegramWidget/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void TelegramBotAuthRequest_ToCommand_MapsTelegramUserId() {
        var request = new TelegramBotAuthHttpRequest(TelegramUserId: 123456);

        TelegramBotAuthCommand command = request.ToCommand();

        Assert.Equal(request.TelegramUserId, command.TelegramUserId);
    }

    [Fact]
    public void TelegramBotAuthRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new TelegramBotAuthHttpRequest(TelegramUserId: 123456);
        HttpContext httpContext = CreateHttpContext("203.0.113.16", "TelegramBot/1.0");

        TelegramBotAuthCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.TelegramUserId, command.TelegramUserId);
        Assert.Equal("telegram-bot", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.16", command.ClientContext.IpAddress);
        Assert.Equal("TelegramBot/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void AdminSsoExchangeRequest_ToCommand_MapsCode() {
        var request = new AdminSsoExchangeHttpRequest("sso-code");

        AdminSsoExchangeCommand command = request.ToCommand();

        Assert.Equal(request.Code, command.Code);
    }

    [Fact]
    public void AdminSsoExchangeRequest_ToCommand_WithHttpContext_MapsClientContext() {
        var request = new AdminSsoExchangeHttpRequest("sso-code");
        HttpContext httpContext = CreateHttpContext("203.0.113.17", "AdminSso/1.0");

        AdminSsoExchangeCommand command = request.ToCommand(httpContext);

        Assert.Equal(request.Code, command.Code);
        Assert.Equal("admin-sso", command.ClientContext!.AuthProvider);
        Assert.Equal("203.0.113.17", command.ClientContext.IpAddress);
        Assert.Equal("AdminSso/1.0", command.ClientContext.UserAgent);
    }

    [Fact]
    public void UserId_ToResendVerificationCommand_MapsUserIdAndClientOrigin() {
        var userId = Guid.NewGuid();

        ResendEmailVerificationCommand command = userId.ToResendVerificationCommand("https://fooddiary.club");

        Assert.Equal(userId, command.UserId);
        Assert.Equal("https://fooddiary.club", command.ClientOrigin);
    }

    [Fact]
    public void UserId_ToAdminSsoStartCommand_MapsUserId() {
        var userId = Guid.NewGuid();

        var command = userId.ToAdminSsoStartCommand(Guid.NewGuid(), 4);

        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public void VerifyEmailRequest_ToCommand_MapsAllFields() {
        var request = new VerifyEmailHttpRequest(Guid.NewGuid(), "verification-token");

        VerifyEmailCommand command = request.ToCommand();

        Assert.Equal(request.UserId, command.UserId);
        Assert.Equal(request.Token, command.Token);
    }

    [Fact]
    public void ConfirmPasswordResetRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var request = new ConfirmPasswordResetHttpRequest(
            UserId: userId,
            Token: "reset-token",
            NewPassword: "N3wP@ssword");

        ConfirmPasswordResetCommand command = request.ToCommand();

        Assert.Equal(request.UserId, command.UserId);
        Assert.Equal(request.Token, command.Token);
        Assert.Equal(request.NewPassword, command.NewPassword);
    }

    [Fact]
    public void RequestPasswordResetRequest_ToCommand_MapsClientOrigin() {
        var request = new RequestPasswordResetHttpRequest(
            Email: "alex@example.com",
            ClientOrigin: "https://fooddiary.club");

        RequestPasswordResetCommand command = request.ToCommand();

        Assert.Equal(request.Email, command.Email);
        Assert.Equal(request.ClientOrigin, command.ClientOrigin);
    }

    [Fact]
    public void AuthenticationModel_ToHttpResponse_MapsTokensAndUser() {
        var userId = Guid.NewGuid();
        var model = new AuthenticationModel(
            "access-token",
            "refresh-token",
            CreateUserModel(userId));

        AuthenticationHttpResponse response = model.ToHttpResponse();

        Assert.Equal("access-token", response.AccessToken);
        Assert.Equal("refresh-token", response.RefreshToken);
        Assert.Equal(userId, response.User.Id);
        Assert.Equal("alex@example.com", response.User.Email);
        Assert.Equal("Alex", response.User.FirstName);
    }

    [Fact]
    public void AuthenticationResponses_WithRequiredPasswordChange_OnlyExposeSignInFields() {
        var id = Guid.NewGuid();
        UserModel user = CreateUserModel(id) with { MustChangePassword = true, WeightKg = 67, DesiredWaistCm = 75 };
        var principal = new UserAuthenticationPrincipalModel(new UserId(id), user.Email, ["Admin"], AccessTokenCapUtc: null, user);
        var session = new BrowserSessionModel("fixture", Guid.NewGuid(), DateTime.UtcNow.AddMinutes(1), RememberMe: false, principal);

        AuthenticationHttpResponse login = new AuthenticationModel("access-token", "refresh-token", user).ToHttpResponse();
        AuthenticationHttpResponse restored = session.ToHttpResponse();

        Assert.Multiple(
            () => Assert.True(login.User.MustChangePassword),
            () => Assert.Equal(id, login.User.Id),
            () => Assert.Equal(user.Email, login.User.Email),
            () => Assert.Null(login.User.FirstName),
            () => Assert.Null(login.User.WeightKg),
            () => Assert.Null(login.User.ActivityLevel),
            () => Assert.Null(restored.User.DesiredWaistCm),
            () => Assert.Equal(login.User.ActivityLevel, restored.User.ActivityLevel),
            () => Assert.Empty(restored.Roles!));
    }

    [Fact]
    public void AdminSsoStartModel_ToHttpResponse_MapsCodeAndExpiration() {
        DateTime expiresAtUtc = DateTime.UtcNow.AddMinutes(5);
        var model = new AdminSsoStartModel("sso-code", expiresAtUtc);

        AdminSsoStartHttpResponse response = model.ToHttpResponse();

        Assert.Equal("sso-code", response.Code);
        Assert.Equal(expiresAtUtc, response.ExpiresAtUtc);
    }

    private static HttpContext CreateHttpContext(string ipAddress, string userAgent) {
        var httpContext = new DefaultHttpContext();
        httpContext.Connection.RemoteIpAddress = IPAddress.Parse(ipAddress);
        httpContext.Request.Headers.UserAgent = userAgent;
        return httpContext;
    }

    private static UserModel CreateUserModel(Guid id) =>
        new(
            id,
            "alex@example.com",
            HasPassword: true,
            FirstName: "Alex",
            LastName: "Doe",
            BirthDate: null,
            Gender: null,
            WeightKg: null,
            DesiredWeightKg: null,
            DesiredWaistCm: null,
            HeightCm: null,
            ActivityLevel: "Sedentary",
            DailyCalorieTarget: null,
            ProteinTarget: null,
            FatTarget: null,
            CarbTarget: null,
            FiberTarget: null,
            StepGoal: null,
            WaterGoal: null,
            HydrationGoal: null,
            Language: "en",
            Theme: "default",
            UiStyle: "default",
            PushNotificationsEnabled: false,
            FastingPushNotificationsEnabled: false,
            SocialPushNotificationsEnabled: false,
            FastingCheckInReminderHours: 8,
            FastingCheckInFollowUpReminderHours: 2,
            ProfileImage: null,
            ProfileImageAssetId: null,
            DashboardLayout: null,
            IsActive: true,
            IsEmailConfirmed: true,
            LastLoginAtUtc: null,
            AiConsentAcceptedAt: null);
}
