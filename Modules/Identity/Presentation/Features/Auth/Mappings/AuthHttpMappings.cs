using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.AdminSsoExchange;
using FoodDiary.Modules.Admin.Contracts.Commands.ExchangeAdminImpersonation;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.AdminSsoStart;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.ConfirmPasswordReset;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.GoogleLogin;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkGoogle;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkTelegram;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Login;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithEmailCode;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestEmailLoginCode;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Logout;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RefreshToken;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Register;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestPasswordReset;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.ResendEmailVerification;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RestoreAccount;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokeOtherSessions;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokeSession;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramBotAuth;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramLoginWidget;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.TelegramVerify;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.VerifyEmail;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetActiveSessions;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.RestoreBrowserSession;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.LogoutBrowserSession;
using FoodDiary.Modules.Identity.Application.Authentication.Queries.GetBrowserSessionProfile;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Security;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Mappings;

public static class AuthHttpMappings {
    public static RestoreBrowserSessionCommand InvalidBrowserSessionRestoration() => new(Credential: null);

    extension(string? credential) {
        public RestoreBrowserSessionCommand ToBrowserRestoreCommand(bool rememberMe = false, bool admin = false) => new(credential, rememberMe, admin);
        public LogoutBrowserSessionCommand ToBrowserLogoutCommand() => new(credential);
    }

    extension(Guid userId) {
        public GetBrowserSessionProfileQuery ToBrowserSessionProfileQuery() => new(new UserId(userId));
    }

    extension(ExchangeImpersonationHttpRequest request) {
        public ExchangeAdminImpersonationCommand ToCommand() => new(request.Code);
    }
    extension(RegisterHttpRequest request) {
        public RegisterCommand ToCommand() {
            return new RegisterCommand(
                Email: request.Email,
                Password: request.Password,
                Language: request.Language,
                ClientOrigin: request.ClientOrigin);
        }
        public RegisterCommand ToCommand(HttpContext httpContext) {
            return new RegisterCommand(
                Email: request.Email,
                Password: request.Password,
                Language: request.Language,
                ClientOrigin: request.ClientOrigin,
                ClientContext: httpContext.ToAuthenticationClientContext("password-register"));
        }
    }

    extension(RestoreAccountHttpRequest request) {
        public RestoreAccountCommand ToCommand() {
            return new RestoreAccountCommand(
                Email: request.Email,
                Password: request.Password,
                RememberMe: request.RememberMe);
        }
        public RestoreAccountCommand ToCommand(HttpContext httpContext) {
            return new RestoreAccountCommand(
                Email: request.Email,
                Password: request.Password,
                RememberMe: request.RememberMe,
                ClientContext: httpContext.ToAuthenticationClientContext("password-restore"));
        }
    }

    extension(RequestEmailLoginCodeHttpRequest request) {
        public RequestEmailLoginCodeCommand ToCommand(HttpContext context) => new(
            request.Email, request.Language, ExistingAccountOnly: request.ExistingAccountOnly || UsesTelegramTransport(context));
    }

    extension(EmailCodeLoginHttpRequest request) {
        public LoginWithEmailCodeCommand ToCommand(HttpContext context) => new(
            request.Email, request.Code, context.ToAuthenticationClientContext("email-code"), request.RememberMe,
            request.ExpectedUserId, request.ExistingAccountOnly);
    }

    extension(LoginHttpRequest request) {
        public LoginCommand ToCommand() {
            return new LoginCommand(
                Email: request.Email,
                Password: request.Password,
                RememberMe: request.RememberMe,
                ExpectedUserId: request.ExpectedUserId);
        }
        public LoginCommand ToCommand(HttpContext httpContext) {
            return new LoginCommand(
                Email: request.Email,
                Password: request.Password,
                RememberMe: request.RememberMe,
                ClientContext: httpContext.ToAuthenticationClientContext("password"),
                ExpectedUserId: request.ExpectedUserId);
        }

        public LoginCommand ToAdminCommand(HttpContext httpContext) => request.ToCommand() with {
            RememberMe = false,
            ClientContext = httpContext.ToAuthenticationClientContext("password", replaceBrowserSession: false, confirmAdmin: true),
        };
    }

    extension(GoogleLoginHttpRequest request) {
        public GoogleLoginCommand ToCommand() {
            return new GoogleLoginCommand(
                Credential: request.Credential,
                RememberMe: request.RememberMe,
                ExpectedUserId: request.ExpectedUserId,
                AuthorizationCodeOrigin: request.AuthorizationCode ? string.Empty : null);
        }
        public GoogleLoginCommand ToCommand(HttpContext httpContext) {
            GoogleLoginCommand command = request.ToCommand() with {
                ClientContext = httpContext.ToAuthenticationClientContext("google"),
            };
            if (request.AuthorizationCode && httpContext.Request.Headers[BrowserSessionCookieService.ClientHeader] == "web") {
                return command with { AuthorizationCodeOrigin = httpContext.Request.Headers.Origin.ToString() };
            }
            return command;
        }

        public GoogleLoginCommand ToAdminCommand(HttpContext httpContext) => request.ToCommand() with {
            RememberMe = false,
            ClientContext = httpContext.ToAuthenticationClientContext("google", replaceBrowserSession: false, confirmAdmin: true),
        };
    }

    extension(GoogleLoginHttpRequest request) {
        public LinkGoogleCommand ToLinkCommand(Guid userId) {
            return new LinkGoogleCommand(
                UserId: userId,
                Credential: request.Credential);
        }
    }

    extension(RefreshTokenHttpRequest request) {
        public RefreshTokenCommand ToCommand() {
            return new RefreshTokenCommand(RefreshToken: request.RefreshToken ?? string.Empty);
        }
    }

    extension(TelegramAuthHttpRequest request) {
        public TelegramVerifyCommand ToCommand() {
            return new TelegramVerifyCommand(InitData: request.InitData);
        }
        public TelegramVerifyCommand ToCommand(HttpContext httpContext) {
            return new TelegramVerifyCommand(
                InitData: request.InitData,
                ClientContext: httpContext.ToAuthenticationClientContext("telegram-mini-app"));
        }
        public LinkTelegramCommand ToLinkCommand(Guid userId) {
            return new LinkTelegramCommand(
                UserId: userId,
                InitData: request.InitData);
        }
    }

    extension(TelegramBotAuthHttpRequest request) {
        public TelegramBotAuthCommand ToCommand() {
            return new TelegramBotAuthCommand(TelegramUserId: request.TelegramUserId);
        }
        public TelegramBotAuthCommand ToCommand(HttpContext httpContext) {
            return new TelegramBotAuthCommand(
                TelegramUserId: request.TelegramUserId,
                ClientContext: httpContext.ToAuthenticationClientContext("telegram-bot"));
        }
    }

    extension(AdminSsoExchangeHttpRequest request) {
        public AdminSsoExchangeCommand ToCommand() {
            return new AdminSsoExchangeCommand(Code: request.Code);
        }
        public AdminSsoExchangeCommand ToCommand(HttpContext httpContext) {
            return new AdminSsoExchangeCommand(
                Code: request.Code,
                ClientContext: httpContext.ToAuthenticationClientContext("admin-sso", replaceBrowserSession: false));
        }
    }

    extension(Guid userId) {
        public GetActiveSessionsQuery ToGetActiveSessionsQuery(Guid currentSessionId, int page, int limit) =>
            new(new UserId(userId), new RefreshTokenSessionId(currentSessionId), page, limit);

        public RevokeSessionCommand ToRevokeSessionCommand(Guid currentSessionId, Guid sessionId) =>
            new(new UserId(userId), new RefreshTokenSessionId(currentSessionId), new RefreshTokenSessionId(sessionId));

        public RevokeOtherSessionsCommand ToRevokeOtherSessionsCommand(Guid currentSessionId) =>
            new(new UserId(userId), new RefreshTokenSessionId(currentSessionId));

        public ResendEmailVerificationCommand ToResendVerificationCommand(string? clientOrigin = null) {
            return new ResendEmailVerificationCommand(
                UserId: userId,
                ClientOrigin: clientOrigin);
        }
        public AdminSsoStartCommand ToAdminSsoStartCommand(Guid sessionId, long? securityVersion) {
            return new AdminSsoStartCommand(userId, sessionId, securityVersion);
        }
    }

    extension(string? refreshToken) {
        public LogoutCommand ToLogoutCommand() => new(refreshToken);
    }

    extension(VerifyEmailHttpRequest request) {
        public VerifyEmailCommand ToCommand() {
            return new VerifyEmailCommand(
                UserId: request.UserId,
                Token: request.Token);
        }
    }

    extension(RequestPasswordResetHttpRequest request) {
        public RequestPasswordResetCommand ToCommand() {
            return new RequestPasswordResetCommand(
                Email: request.Email,
                ClientOrigin: request.ClientOrigin);
        }
    }

    extension(ConfirmPasswordResetHttpRequest request) {
        public ConfirmPasswordResetCommand ToCommand(HttpContext context) => request.ToCommand() with {
            ClientContext = context.ToAuthenticationClientContext("password-reset"),
        };

        public ConfirmPasswordResetCommand ToCommand() {
            return new ConfirmPasswordResetCommand(
                UserId: request.UserId,
                Token: request.Token,
                NewPassword: request.NewPassword);
        }
    }

    extension(TelegramLoginWidgetHttpRequest request) {
        public TelegramLoginWidgetCommand ToCommand() {
            return new TelegramLoginWidgetCommand(
                Id: request.Id,
                AuthDate: request.AuthDate,
                Hash: request.Hash,
                Username: request.Username,
                FirstName: request.FirstName,
                LastName: request.LastName,
                PhotoUrl: request.PhotoUrl);
        }
        public TelegramLoginWidgetCommand ToCommand(HttpContext httpContext) {
            return new TelegramLoginWidgetCommand(
                Id: request.Id,
                AuthDate: request.AuthDate,
                Hash: request.Hash,
                Username: request.Username,
                FirstName: request.FirstName,
                LastName: request.LastName,
                PhotoUrl: request.PhotoUrl,
                ClientContext: httpContext.ToAuthenticationClientContext("telegram-login-widget"));
        }
    }

    private static bool UsesTelegramTransport(HttpContext context) =>
        context.Request.Headers[BrowserSessionCookieService.ClientHeader] == "telegram";

    extension(HttpContext httpContext) {
        internal AuthenticationClientContext ToAuthenticationClientContext(string authProvider, bool replaceBrowserSession = true, bool confirmAdmin = false) {
            bool admin = confirmAdmin || string.Equals(authProvider, "admin-sso", StringComparison.Ordinal);
            bool bearer = !admin && (string.Equals(authProvider, "telegram-bot", StringComparison.Ordinal) || UsesTelegramTransport(httpContext));
            AuthenticationCredentialKind kind = admin ? AuthenticationCredentialKind.AdminBrowser : AuthenticationCredentialKind.Browser;
            if (bearer) {
                kind = AuthenticationCredentialKind.Bearer;
            }
            RefreshTokenSessionId? previousSessionId = null;
            if (!bearer && httpContext.Request.Cookies.ContainsKey(BrowserSessionCookieService.PreviousCookieName(httpContext, admin))) {
                previousSessionId = httpContext.RequestServices.GetRequiredService<BrowserSessionCookieService>()
                    .ReadPreviousSessionId(httpContext, admin);
            }
            return new AuthenticationClientContext(
                authProvider,
                httpContext.Connection.RemoteIpAddress?.ToString(),
                httpContext.Request.Headers.UserAgent.ToString(),
                replaceBrowserSession ? httpContext.Request.Cookies[RefreshTokenCookieService.CookieName] : null,
                kind,
                bearer ? null : httpContext.Request.Cookies[BrowserSessionCookieService.CookieName(httpContext, admin)],
                previousSessionId,
                AdminAccessConfirmed: confirmAdmin);
        }
    }
}
