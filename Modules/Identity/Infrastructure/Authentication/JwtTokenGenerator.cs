using System.Globalization;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Authentication.Contracts.Options;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace FoodDiary.Modules.Identity.Infrastructure.Authentication;

public sealed class JwtTokenGenerator : IJwtTokenGenerator {
    private readonly TimeProvider _dateTimeProvider;
    private readonly string _issuer;
    private readonly string _audience;
    private readonly SymmetricSecurityKey _signingKey;
    private readonly int _accessTokenExpirationMinutes;
    private readonly int _refreshTokenExpirationMinutes;
    private readonly int _rememberMeRefreshTokenExpirationMinutes;

    public JwtTokenGenerator(IOptions<JwtOptions> options, TimeProvider dateTimeProvider) {
        JwtOptions jwtOptions = options.Value;
        _dateTimeProvider = dateTimeProvider;
        string secretKey = jwtOptions.SecretKey;
        _issuer = jwtOptions.Issuer;
        _audience = jwtOptions.Audience;

        if (!JwtOptions.HasValidSecretKey(jwtOptions)) {
            throw new InvalidOperationException($"{JwtOptions.SectionName}:SecretKey is not configured.");
        }

        if (string.IsNullOrWhiteSpace(_issuer)) {
            throw new InvalidOperationException($"{JwtOptions.SectionName}:Issuer is not configured.");
        }

        if (string.IsNullOrWhiteSpace(_audience)) {
            throw new InvalidOperationException($"{JwtOptions.SectionName}:Audience is not configured.");
        }

        _signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secretKey));
        _accessTokenExpirationMinutes = jwtOptions.ExpirationMinutes > 0 ? jwtOptions.ExpirationMinutes : 60;
        int refreshDays = jwtOptions.RefreshTokenExpirationDays > 0 ? jwtOptions.RefreshTokenExpirationDays : 7;
        _refreshTokenExpirationMinutes = refreshDays * 1440;
        int rememberMeRefreshDays = jwtOptions.RememberMeRefreshTokenExpirationDays > 0
            ? jwtOptions.RememberMeRefreshTokenExpirationDays
            : 90;
        _rememberMeRefreshTokenExpirationMinutes = rememberMeRefreshDays * 1440;
    }

    public string GenerateAccessToken(
        UserId userId,
        string? email,
        IReadOnlyCollection<string> roles,
        long securityVersion = 0) =>
        GenerateToken(
            userId,
            email,
            roles,
            JwtTokenUseClaimNames.Access,
            _accessTokenExpirationMinutes,
            expiresAtUtc: null,
            impersonation: null,
            securityVersion);

    public string GenerateAccessToken(
        UserId userId,
        string? email,
        IReadOnlyCollection<string> roles,
        DateTime? expiresAtUtc,
        long securityVersion,
        RefreshTokenSessionId refreshSessionId) =>
        GenerateToken(
            userId,
            email,
            roles,
            JwtTokenUseClaimNames.Access,
            _accessTokenExpirationMinutes,
            expiresAtUtc,
            impersonation: null,
            securityVersion,
            refreshSessionId: refreshSessionId);

    public string GenerateAccessToken(
        UserId userId,
        string? email,
        IReadOnlyCollection<string> roles,
        DateTime? expiresAtUtc,
        long securityVersion = 0) =>
        GenerateToken(
            userId,
            email,
            roles,
            JwtTokenUseClaimNames.Access,
            _accessTokenExpirationMinutes,
            expiresAtUtc,
            impersonation: null,
            securityVersion);

    public string GenerateAccessToken(
        UserId userId,
        string? email,
        IReadOnlyCollection<string> roles,
        JwtImpersonationContext impersonation,
        long securityVersion = 0) =>
        GenerateToken(
            userId,
            email,
            roles,
            JwtTokenUseClaimNames.Access,
            _accessTokenExpirationMinutes,
            expiresAtUtc: null,
            impersonation,
            securityVersion);

    public string GenerateRefreshToken(
        UserId userId,
        string? email,
        IReadOnlyCollection<string> roles,
        bool rememberMe = false,
        RefreshTokenSessionId? refreshSessionId = null) =>
        GenerateToken(
            userId,
            email,
            [],
            JwtTokenUseClaimNames.Refresh,
            rememberMe ? _rememberMeRefreshTokenExpirationMinutes : _refreshTokenExpirationMinutes,
            expiresAtUtc: null,
            impersonation: null,
            securityVersion: null,
            rememberMe,
            refreshSessionId);

    public DateTime ReadAccessTokenExpirationUtc(string accessToken) => ReadIssuedTokenExpirationUtc(accessToken);

    public DateTime ReadRefreshTokenExpirationUtc(string refreshToken) => ReadIssuedTokenExpirationUtc(refreshToken);

    private static DateTime ReadIssuedTokenExpirationUtc(string token) =>
        new JwtSecurityTokenHandler().ReadJwtToken(token).ValidTo;

    public (UserId userId, string? email, bool rememberMe, RefreshTokenSessionId? refreshSessionId)? ValidateToken(string token) {
        try {
            var tokenHandler = new JwtSecurityTokenHandler();
            tokenHandler.ValidateToken(token, new TokenValidationParameters {
                ValidateIssuerSigningKey = true,
                IssuerSigningKey = _signingKey,
                ValidateIssuer = true,
                ValidIssuer = _issuer,
                ValidateAudience = true,
                ValidAudience = _audience,
                ValidateLifetime = true,
                ClockSkew = TimeSpan.Zero,
            }, out SecurityToken? validatedToken);

            var jwtToken = (JwtSecurityToken)validatedToken;
            if (!jwtToken.Claims.Any(static claim =>
                    string.Equals(claim.Type, JwtTokenUseClaimNames.ClaimType, StringComparison.Ordinal) &&
                    string.Equals(claim.Value, JwtTokenUseClaimNames.Refresh, StringComparison.Ordinal))) {
                return null;
            }

            var userIdValue = Guid.Parse(jwtToken.Claims.First(x => string.Equals(x.Type, ClaimTypes.NameIdentifier, StringComparison.Ordinal)).Value);
            string? email = jwtToken.Claims.FirstOrDefault(x => string.Equals(x.Type, ClaimTypes.Email, StringComparison.Ordinal))?.Value;
            bool rememberMe = jwtToken.Claims.Any(static x =>
                string.Equals(x.Type, JwtClaimNames.RememberMe, StringComparison.Ordinal) &&
                string.Equals(x.Value, "true", StringComparison.OrdinalIgnoreCase));
            string? refreshSessionIdClaim = jwtToken.Claims.FirstOrDefault(static x =>
                string.Equals(x.Type, JwtClaimNames.RefreshSessionId, StringComparison.Ordinal))?.Value;
            RefreshTokenSessionId? refreshSessionId = Guid.TryParse(refreshSessionIdClaim, out Guid parsedRefreshSessionId)
                ? new RefreshTokenSessionId(parsedRefreshSessionId)
                : null;

            return (new UserId(userIdValue), email, rememberMe, refreshSessionId);
        } catch (Exception ex) when (ex is SecurityTokenException or ArgumentException or FormatException or InvalidOperationException) {
            return null;
        }
    }

    private string GenerateToken(
        UserId userId,
        string? email,
        IReadOnlyCollection<string> roles,
        string tokenUse,
        int expirationMinutes,
        DateTime? expiresAtUtc,
        JwtImpersonationContext? impersonation,
        long? securityVersion,
        bool rememberMe = false,
        RefreshTokenSessionId? refreshSessionId = null) {
        var credentials = new SigningCredentials(_signingKey, SecurityAlgorithms.HmacSha256);

        var claims = new List<Claim> {
            new(ClaimTypes.NameIdentifier, userId.Value.ToString()),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
            new(JwtTokenUseClaimNames.ClaimType, tokenUse),
        };

        if (!string.IsNullOrWhiteSpace(email)) {
            claims.Add(new Claim(ClaimTypes.Email, email));
        } else {
            claims.Add(new Claim("fd_email_optional", "true"));
        }

        if (impersonation is not null) {
            claims.Add(new Claim(JwtImpersonationClaimNames.IsImpersonation, "true"));
            claims.Add(new Claim(JwtImpersonationClaimNames.ActorUserId, impersonation.ActorUserId.Value.ToString()));
            claims.Add(new Claim(JwtImpersonationClaimNames.ActorSecurityVersion,
                impersonation.ActorSecurityVersion.ToString(CultureInfo.InvariantCulture)));
            claims.Add(new Claim(JwtImpersonationClaimNames.ActorSessionId, impersonation.ActorSessionId.ToString()));
            claims.Add(new Claim(JwtImpersonationClaimNames.Reason, impersonation.Reason));
        }

        if (securityVersion.HasValue) {
            claims.Add(new Claim(
                JwtSecurityClaimNames.SecurityVersion,
                securityVersion.Value.ToString(CultureInfo.InvariantCulture)));
        }

        if (rememberMe) {
            claims.Add(new Claim(JwtClaimNames.RememberMe, "true"));
        }

        if (refreshSessionId.HasValue) {
            claims.Add(new Claim(JwtClaimNames.RefreshSessionId, refreshSessionId.Value.ToString()));
        }

        claims.AddRange(roles.Select(role => new Claim(ClaimTypes.Role, role)));

        DateTime configuredExpiresAtUtc = _dateTimeProvider.GetUtcNow().UtcDateTime.AddMinutes(expirationMinutes);
        DateTime tokenExpiresAtUtc = expiresAtUtc < configuredExpiresAtUtc
            ? expiresAtUtc.Value.ToUniversalTime()
            : configuredExpiresAtUtc;

        var token = new JwtSecurityToken(
            issuer: _issuer,
            audience: _audience,
            claims: claims,
            expires: tokenExpiresAtUtc,
            signingCredentials: credentials);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    private static class JwtClaimNames {
        public const string RememberMe = "remember_me";
        public const string RefreshSessionId = "refresh_session_id";
    }
}
