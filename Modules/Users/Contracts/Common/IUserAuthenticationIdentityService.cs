using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserAuthenticationIdentityService {
    Task<UserEmailLoginTargetModel?> GetEmailLoginTargetAsync(
        string email,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> AuthenticateEmailCodeAsync(
        UserEmailLoginTargetModel target,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> AuthenticatePasswordAsync(
        string email,
        string password,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> CompletePasswordResetAsync(
        UserId userId,
        string token,
        string newPassword,
        DateTime completedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> AuthenticateGoogleAsync(
        UserGoogleAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> AuthenticateFacebookAsync(
        UserFacebookAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> AuthenticateLinkedGoogleAsync(
        UserGoogleAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> AuthenticateTelegramAsync(
        long telegramUserId,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<UserPasswordResetIssueModel> IssuePasswordResetAsync(
        string email,
        string token,
        DateTime expiresAtUtc,
        DateTime issuedAtUtc,
        TimeSpan resendCooldown,
        Func<string, CancellationToken, Task<bool>> tryReserveDeliveryAsync,
        CancellationToken cancellationToken = default);

    Task<Result<bool>> VerifyEmailAsync(
        UserId userId,
        string token,
        DateTime verifiedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserModel>> LinkGoogleAsync(
        UserId userId,
        string email,
        string issuer,
        string subject,
        CancellationToken cancellationToken = default);

    Task<Result<UserModel>> LinkFacebookAsync(
        UserId userId,
        UserFacebookAuthenticationModel identity,
        CancellationToken cancellationToken = default);

    Task<Result<UserModel>> LinkTelegramAsync(
        UserId userId,
        long telegramUserId,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> RecordAuthenticationAsync(
        UserId userId,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserAuthenticationPrincipalModel>> GetAuthenticationPrincipalAsync(
        UserId userId,
        DateTime evaluatedAtUtc,
        CancellationToken cancellationToken = default);

    Task<Result<UserEmailVerificationDeliveryModel?>> IssueEmailVerificationAsync(
        UserId userId,
        string tokenHash,
        DateTime expiresAtUtc,
        DateTime issuedAtUtc,
        TimeSpan resendCooldown,
        Func<string, CancellationToken, Task<bool>> tryReserveDeliveryAsync,
        CancellationToken cancellationToken = default);
}
