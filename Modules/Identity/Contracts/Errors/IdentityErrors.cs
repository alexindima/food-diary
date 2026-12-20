using FoodDiary.Results;
using System.Globalization;

namespace FoodDiary.Modules.Identity.Contracts.Errors;

public static class IdentityErrors {
    public static Error InvalidEmailLoginCode => new(
        "Authentication.InvalidEmailLoginCode",
        "The sign-in code is invalid or has expired. Request a new code.",
        Kind: ErrorKind.Unauthorized);

    public static Error FacebookUnavailable => new(
        "Authentication.FacebookUnavailable",
        "Facebook sign-in is unavailable. Choose another sign-in method.",
        Kind: ErrorKind.Validation);

    public static Error InvalidFacebookCredential => new(
        "Authentication.InvalidFacebookCredential",
        "Facebook sign-in could not be verified. Start a new sign-in attempt.",
        Kind: ErrorKind.Unauthorized);

    public static Error InvalidPasskey => new(
        "Authentication.InvalidPasskey",
        "The passkey could not be verified. Start a new sign-in attempt.",
        Kind: ErrorKind.Unauthorized);

    public static Error PasskeyRegistrationFailed => new(
        "Authentication.PasskeyRegistrationFailed",
        "The passkey could not be added. Check your registered keys and try again.",
        Kind: ErrorKind.Validation);

    public static Error PasskeyReauthenticationRequired => new(
        "Authentication.PasskeyReauthenticationRequired",
        "Sign in to this account again before managing passkeys.",
        Kind: ErrorKind.Forbidden);

    public static Error ReauthenticationRequired => new(
        "Authentication.ReauthenticationRequired",
        "Confirm this account with its password or Google sign-in to continue.",
        Kind: ErrorKind.Forbidden);

    public static Error ReauthenticationAccountMismatch => new(
        "Authentication.ReauthenticationAccountMismatch",
        "Sign in to the account that requested confirmation.",
        Kind: ErrorKind.Forbidden);

    public static Error PasswordLoginThrottled(int retryAfterSeconds) => new(
        "RateLimit.Exceeded",
        "Too many requests. Try again later.",
        Kind: ErrorKind.RateLimited,
        Details: new Dictionary<string, string[]>(StringComparer.Ordinal) {
            ["retryAfterSeconds"] = [Math.Max(1, retryAfterSeconds).ToString(CultureInfo.InvariantCulture)],
        });

    public static Error GoogleInvalidToken => new(
        "Authentication.GoogleInvalidToken",
        "Google credential is invalid.",
        Kind: ErrorKind.Unauthorized);

    public static Error GoogleNotConfigured => new(
        "Authentication.GoogleNotConfigured",
        "Google authentication is not configured.",
        Kind: ErrorKind.Internal);

    public static Error GoogleEmailNotVerified => new(
        "Authentication.GoogleEmailNotVerified",
        "Google account email is not verified.",
        Kind: ErrorKind.Unauthorized);

    public static Error TelegramInvalidData => new(
        "Authentication.TelegramInvalidData",
        "Telegram auth data is invalid.",
        Kind: ErrorKind.Validation);

    public static Error TelegramAuthExpired => new(
        "Authentication.TelegramAuthExpired",
        "Telegram auth data has expired.",
        Kind: ErrorKind.Unauthorized);

    public static Error TelegramAssertionAlreadyUsed => new(
        "Authentication.TelegramAssertionAlreadyUsed",
        "Telegram authentication data has already been used.",
        Kind: ErrorKind.Unauthorized);

    public static Error TelegramNotConfigured => new(
        "Authentication.TelegramNotConfigured",
        "Telegram authentication is not configured.",
        Kind: ErrorKind.Internal);

    public static Error TelegramBotNotConfigured => new(
        "Authentication.TelegramBotNotConfigured",
        "Telegram bot authentication is not configured.",
        Kind: ErrorKind.Internal);

    public static Error TelegramBotInvalidSecret => new(
        "Authentication.TelegramBotInvalidSecret",
        "Telegram bot secret is invalid.",
        Kind: ErrorKind.Unauthorized);

    public static Error AdminSsoInvalidCode => new(
        "Authentication.AdminSsoInvalidCode",
        "Admin SSO code is invalid or expired.",
        Kind: ErrorKind.Unauthorized);

    public static Error AdminSsoForbidden => new(
        "Authentication.AdminSsoForbidden",
        "User is not allowed to access admin SSO.",
        Kind: ErrorKind.Forbidden);
}
