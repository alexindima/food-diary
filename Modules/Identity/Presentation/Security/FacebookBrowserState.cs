using System.Security.Claims;
using System.Security.Cryptography;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;

namespace FoodDiary.Modules.Identity.Presentation.Security;

/// <summary>Correlates a single OAuth round trip with the initiating browser, action and session.</summary>
public sealed class FacebookBrowserState(IDataProtectionProvider protection, TimeProvider clock) {
    private const string Cookie = "fooddiary.facebook";

    public string Begin(HttpContext context, bool link) =>
        Binding(context, link) is null ? string.Empty : SecurityTokenGenerator.GenerateUrlSafeToken();

    public void Write(HttpContext context, bool link, string state) {
        string binding = Binding(context, link) ?? throw new InvalidOperationException("Missing Facebook browser binding.");
        DateTimeOffset expires = clock.GetUtcNow().AddMinutes(10);
        string value = Protector(binding).Protect(state, expires);
        context.Response.Cookies.Append(Name(context), value, Options(context, expires));
    }

    public bool Consume(HttpContext context, bool link, string state) {
        string? binding = Binding(context, link);
        string? cookie = context.Request.Cookies[Name(context)];
        if (binding is null || string.IsNullOrEmpty(cookie) || cookie.Length > 1024 || string.IsNullOrWhiteSpace(state)) {
            return false;
        }
        try {
            string expected = Protector(binding).Unprotect(cookie, out DateTimeOffset expires);
            if (expires <= clock.GetUtcNow() || !string.Equals(expected, state, StringComparison.Ordinal)) {
                return false;
            }
        } catch (CryptographicException) {
            return false;
        }

        context.Response.Cookies.Delete(Name(context), Options(context, expires: null));
        return true;
    }

    private static string? Binding(HttpContext context, bool link) {
        if (BrowserSessionCookieService.IsAdmin(context) || ImpersonationCookieService.HasContext(context) ||
            context.Request.Headers.ContainsKey("Authorization") || context.Request.Headers[BrowserSessionCookieService.ClientHeader] == "telegram") {
            return null;
        }
        if (context.User.Identity?.IsAuthenticated != true) {
            return link ? null : "login";
        }
        if (!string.Equals(context.User.Identity.AuthenticationType, BrowserSessionCookieService.Scheme, StringComparison.Ordinal) ||
            !Guid.TryParse(context.User.FindFirstValue(JwtSecurityClaimNames.RefreshSessionId), out Guid session) || session == Guid.Empty) {
            return null;
        }
        return $"{(link ? "link" : "login")}:{session:D}";
    }

    private ITimeLimitedDataProtector Protector(string binding) =>
        protection.CreateProtector("FoodDiary.Facebook.BrowserState.v1", binding).ToTimeLimitedDataProtector();

    private static string Name(HttpContext context) => context.Request.IsHttps ? "__Host-" + Cookie : Cookie;

    private static CookieOptions Options(HttpContext context, DateTimeOffset? expires) => new() {
        HttpOnly = true,
        Secure = context.Request.IsHttps,
        SameSite = SameSiteMode.Lax,
        IsEssential = true,
        Path = "/",
        Expires = expires,
    };
}
