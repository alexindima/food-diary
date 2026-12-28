using System.Globalization;
using System.Security.Claims;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Queries.CheckAdminMcpPremiumChanges;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using OpenIddict.Abstractions;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace FoodDiary.Modules.Identity.Presentation.Security;

public sealed class AdminMcpAuthorization(
    AdminMcpAuthorizationSettings settings, IUserSessionPrincipalReader principals, IUserAccessTokenSessionReader sessions,
    PrivilegedSessionService privilegedSessions, TimeProvider clock, ISender sender) : IAdminMcpAuthorization {
    private const string ClientClaim = "fd_admin_mcp_client";
    private const string GrantIssuedAtClaim = "fd_admin_mcp_grant_at";
    private const string GrantExpiresAtClaim = "fd_admin_mcp_grant_expires_at";
    private static readonly TimeSpan LegacyGrantLifetime = TimeSpan.FromHours(1);

    public async Task<Guid?> GetCurrentOperatorAsync(ClaimsPrincipal principal, CancellationToken cancellationToken) {
        if (principal.GetAudiences() is not [string audience] ||
            !string.Equals(audience, settings.Resource.AbsoluteUri, StringComparison.Ordinal)) {
            return null;
        }
        return await IsCurrentGrantAsync(principal, cancellationToken) ? settings.OperatorUserId : null;
    }

    internal async Task<bool> IsCurrentGrantAsync(ClaimsPrincipal principal, CancellationToken cancellationToken) =>
        IsCurrentAdminGrant(principal) &&
        TryReadCredentials(principal.GetClaim(Claims.Subject), principal, out Guid sessionId, out long securityVersion) &&
        await IsCurrentOperatorAsync(sessionId, securityVersion, principal.HasScope(AdminMcpAccess.ApplyPremiumScope), cancellationToken);

    internal async Task<bool> CanAuthorizeBrowserAsync(ClaimsPrincipal principal, CancellationToken cancellationToken) =>
        string.Equals(principal.Identity?.AuthenticationType, BrowserSessionCookieService.Scheme, StringComparison.Ordinal) &&
        TryReadCredentials(principal.FindFirstValue(ClaimTypes.NameIdentifier), principal, out Guid sessionId, out long securityVersion) &&
        await IsCurrentOperatorAsync(sessionId, securityVersion, allowSelfPremiumChanges: false, cancellationToken) &&
        await privilegedSessions.IsConfirmedAsync(new UserId(settings.OperatorUserId), sessionId, allowAdminSession: false, cancellationToken);

    internal void StampGrant(ClaimsPrincipal principal) {
        DateTimeOffset issued = clock.GetUtcNow();
        principal.SetClaim(ClientClaim, AdminMcpAccess.ClientId);
        principal.SetClaim(GrantIssuedAtClaim, issued.ToString("O", CultureInfo.InvariantCulture));
        principal.SetClaim(GrantExpiresAtClaim, issued.Add(settings.GrantLifetime).ToString("O", CultureInfo.InvariantCulture));
        principal.SetRefreshTokenLifetime(settings.GrantLifetime);
    }

    private bool IsCurrentAdminGrant(ClaimsPrincipal principal) {
        DateTimeOffset now = clock.GetUtcNow();
        if (!string.Equals(principal.GetClaim(ClientClaim), AdminMcpAccess.ClientId, StringComparison.Ordinal) ||
            !DateTimeOffset.TryParseExact(principal.GetClaim(GrantIssuedAtClaim), "O", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out DateTimeOffset issued) ||
            issued > now || now - issued >= settings.GrantLifetime) {
            return false;
        }

        string? expiration = principal.GetClaim(GrantExpiresAtClaim);
        return expiration is null
            ? now - issued < LegacyGrantLifetime
            : DateTimeOffset.TryParseExact(expiration, "O", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out DateTimeOffset expiresAt) && now < expiresAt;
    }

    private bool TryReadCredentials(string? subject, ClaimsPrincipal principal, out Guid sessionId, out long securityVersion) {
        sessionId = Guid.Empty;
        securityVersion = default;
        return Guid.TryParse(subject, out Guid userId) && userId != Guid.Empty && userId == settings.OperatorUserId &&
            Guid.TryParse(principal.GetClaim(JwtSecurityClaimNames.RefreshSessionId), out sessionId) && sessionId != Guid.Empty &&
            long.TryParse(principal.GetClaim(JwtSecurityClaimNames.SecurityVersion), NumberStyles.None, CultureInfo.InvariantCulture, out securityVersion);
    }

    private async Task<bool> IsCurrentOperatorAsync(Guid sessionId, long securityVersion, bool allowSelfPremiumChanges, CancellationToken cancellationToken) {
        var operatorId = new UserId(settings.OperatorUserId);
        Result<UserSessionPrincipalModel> current = await principals.GetCurrentAsync(operatorId, clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (current.IsFailure || current.Value.MustChangePassword || !current.Value.Roles.Contains(RoleNames.Admin, StringComparer.Ordinal) ||
            !await sessions.IsActiveAsync(operatorId.Value, sessionId, cancellationToken)) {
            return false;
        }

        return current.Value.SecurityVersion == securityVersion ||
            (allowSelfPremiumChanges && await sender.Send(
                new CheckAdminMcpPremiumChangesQuery(operatorId.Value, securityVersion, current.Value.SecurityVersion), cancellationToken));
    }
}
