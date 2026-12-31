using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Common;

using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using System.Security.Cryptography;
using FoodDiary.Modules.Users.Domain.Common;

namespace FoodDiary.Modules.Users.Application.Services;

internal sealed partial class UserAuthenticationIdentityService(
    IUserLookupRepository userLookupRepository,
    IUserWriteRepository userWriteRepository,
    IUserGoogleIdentityRepository googleIdentityUserDirectoryService,
    IPasswordHasher passwordHasher,
    IUserPremiumActivationService premiumActivation,
    IUserCalendarAchievementEvaluationRequest evaluations,
    IUserFacebookIdentityRepository facebookIdentityRepository,
    IEmailLoginAccountStore emailLoginAccounts)
    : IUserAuthenticationIdentityService, IUserAccountRestoration {
    public async Task<Result<UserAuthenticationPrincipalModel>> AuthenticatePasswordAsync(
        string email,
        string password,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository
            .GetByEmailIncludingDeletedAsync(email, cancellationToken);
        if (user?.HasPassword != true || !passwordHasher.Verify(password, user.Password)) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        if (user.DeletedAt is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.AccountDeleted);
        }

        if (!user.IsActive) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        UpgradePasswordHashIfNeeded(user, password);
        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
    }

    public Task<Result<UserAuthenticationPrincipalModel>> AuthenticateGoogleAsync(
        UserGoogleAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) =>
        AuthenticateGoogleAsync(identity, authenticatedAtUtc, allowRegistration: true, cancellationToken);

    public Task<Result<UserAuthenticationPrincipalModel>> AuthenticateLinkedGoogleAsync(
        UserGoogleAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) =>
        AuthenticateGoogleAsync(identity, authenticatedAtUtc, allowRegistration: false, cancellationToken);

    private async Task<Result<UserAuthenticationPrincipalModel>> AuthenticateGoogleAsync(
        UserGoogleAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        bool allowRegistration,
        CancellationToken cancellationToken) {
        User? user = await googleIdentityUserDirectoryService
            .GetByGoogleIdentityIncludingDeletedAsync(identity.Issuer, identity.Subject, cancellationToken);

        if (user is null) {
            if (!allowRegistration) {
                return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.GoogleAccountLinkRequired);
            }
            User? emailOwner = await userLookupRepository
                .GetByEmailIncludingDeletedAsync(identity.Email, cancellationToken);
            if (emailOwner is not null) {
                return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.GoogleAccountLinkRequired);
            }

            user = CreateGoogleUser(identity);
            user.RecordAuthenticationActivity(authenticatedAtUtc);
            await userWriteRepository.AddAsync(user, cancellationToken);
            return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
        }

        if (user.DeletedAt is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.AccountDeleted);
        }

        if (!user.IsActive) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        ApplyGoogleProfile(user, identity);
        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> AuthenticateTelegramAsync(
        long telegramUserId,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository
            .GetByTelegramUserIdIncludingDeletedAsync(telegramUserId, cancellationToken);
        if (user is null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.TelegramNotLinked);
        }

        Error? accessError = CurrentUserAccessPolicy.EnsureCanAccess(user);
        if (accessError is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(accessError);
        }

        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> CompletePasswordResetAsync(
        UserId userId,
        string token,
        string newPassword,
        DateTime completedAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        if (user is null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserErrors.NotFound(userId));
        }

        if (string.IsNullOrWhiteSpace(user.PasswordResetTokenHash) ||
            !user.PasswordResetTokenExpiresAtUtc.HasValue ||
            user.PasswordResetTokenExpiresAtUtc.Value <= completedAtUtc ||
            !passwordHasher.Verify(token, user.PasswordResetTokenHash)) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidToken);
        }

        user.CompletePasswordReset(passwordHasher.Hash(newPassword));
        user.RecordAuthenticationActivity(completedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, completedAtUtc));
    }

    public async Task<UserPasswordResetIssueModel> IssuePasswordResetAsync(
        string email,
        string token,
        DateTime expiresAtUtc,
        DateTime issuedAtUtc,
        TimeSpan resendCooldown,
        Func<string, CancellationToken, Task<bool>> tryReserveDeliveryAsync,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository
            .GetByEmailIncludingDeletedAsync(email, cancellationToken);
        if (user is not { IsActive: true, DeletedAt: null, Email: not null }) {
            return new UserPasswordResetIssueModel(UserPasswordResetIssueStatus.NotEligible);
        }

        // Reserve the actual recipient after eligibility checks, before replacing a usable link.
        if ((user.PasswordResetSentAtUtc.HasValue && issuedAtUtc - user.PasswordResetSentAtUtc.Value < resendCooldown) ||
            !await tryReserveDeliveryAsync(user.Email, cancellationToken)) {
            return new UserPasswordResetIssueModel(UserPasswordResetIssueStatus.Throttled);
        }

        user.SetPasswordResetToken(new UserTokenIssue(
            TokenHash: passwordHasher.Hash(token),
            ExpiresAtUtc: expiresAtUtc,
            IssuedAtUtc: issuedAtUtc));
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return new UserPasswordResetIssueModel(
            UserPasswordResetIssueStatus.Issued,
            new UserPasswordResetDeliveryModel(user.Id.Value, user.Email, user.Language));
    }

    public async Task<Result<bool>> VerifyEmailAsync(
        UserId userId,
        string token,
        DateTime verifiedAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        if (user is null) {
            return Result.Failure<bool>(UserErrors.NotFound(userId));
        }

        if (user.IsEmailConfirmed) {
            return Result.Success(value: false);
        }

        if (string.IsNullOrWhiteSpace(user.EmailConfirmationTokenHash) ||
            !user.EmailConfirmationTokenExpiresAtUtc.HasValue ||
            user.EmailConfirmationTokenExpiresAtUtc.Value <= verifiedAtUtc ||
            !passwordHasher.Verify(token, user.EmailConfirmationTokenHash)) {
            return Result.Failure<bool>(AuthenticationErrors.InvalidToken);
        }

        user.CompleteEmailVerification();
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(value: true);
    }

    public async Task<Result<UserModel>> LinkGoogleAsync(
        UserId userId,
        string email,
        string issuer,
        string subject,
        CancellationToken cancellationToken = default) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UserModel>(userResult.Error);
        }

        User user = userResult.Value;
        if (user.Email is not null && !string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.GoogleAccountEmailMismatch);
        }

        bool hasGoogleIdentity =
            !string.IsNullOrWhiteSpace(user.GoogleIssuer) &&
            !string.IsNullOrWhiteSpace(user.GoogleSubject);
        if (hasGoogleIdentity) {
            bool isSameIdentity =
                string.Equals(user.GoogleIssuer, issuer, StringComparison.Ordinal) &&
                string.Equals(user.GoogleSubject, subject, StringComparison.Ordinal);
            return isSameIdentity
                ? Result.Success(user.ToModel())
                : Result.Failure<UserModel>(UserAuthenticationErrors.GoogleIdentityDifferent);
        }

        User? identityOwner = await googleIdentityUserDirectoryService
            .GetByGoogleIdentityIncludingDeletedAsync(issuer, subject, cancellationToken);
        if (identityOwner is not null && identityOwner.Id != user.Id) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.GoogleIdentityAlreadyLinked);
        }

        if (user.Email is null) {
            User? emailOwner = await userLookupRepository
                .GetByEmailIncludingDeletedAsync(email, cancellationToken);
            if (emailOwner is not null && emailOwner.Id != user.Id) {
                return Result.Failure<UserModel>(UserErrors.EmailAlreadyExists);
            }
            user.AddVerifiedEmail(email);
        }
        user.LinkGoogleIdentity(issuer, subject);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(user.ToModel());
    }

    public async Task<Result<UserModel>> LinkTelegramAsync(
        UserId userId,
        long telegramUserId,
        CancellationToken cancellationToken = default) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UserModel>(userResult.Error);
        }

        User user = userResult.Value;
        if (user.Email is not null && !user.IsEmailConfirmed) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.EmailVerificationRequired);
        }
        if (user.TelegramUserId == telegramUserId) {
            if (!user.TelegramLinkVerifiedForRecovery) {
                user.LinkTelegram(telegramUserId);
                await userWriteRepository.UpdateAsync(user, cancellationToken);
            }
            return Result.Success(user.ToModel());
        }
        if (user.TelegramUserId.HasValue) {
            return Result.Failure<UserModel>(UserErrors.TelegramIdentityDifferent);
        }

        User? identityOwner = await userLookupRepository
            .GetByTelegramUserIdIncludingDeletedAsync(telegramUserId, cancellationToken);
        if (identityOwner is not null && identityOwner.Id != user.Id) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.TelegramAlreadyLinked);
        }

        user.LinkTelegram(telegramUserId);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(user.ToModel());
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> RecordAuthenticationAsync(
        UserId userId,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository
            .GetByIdIncludingDeletedAsync(userId, cancellationToken);
        if (user is null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        if (user.DeletedAt is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.AccountDeleted);
        }

        if (!user.IsActive) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> GetAuthenticationPrincipalAsync(
        UserId userId,
        DateTime evaluatedAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository
            .GetByIdIncludingDeletedAsync(userId, cancellationToken);
        if (user is null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserErrors.NotFound());
        }

        if (user.DeletedAt is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.AccountDeleted);
        }

        if (!user.IsActive) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        return Result.Success(ToAuthenticationPrincipal(user, evaluatedAtUtc));
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> RestoreAccountAsync(
        string email,
        string password,
        DateTime restoredAtUtc,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository
            .GetByEmailIncludingDeletedAsync(email, cancellationToken);
        if (user?.DeletedAt is null || !passwordHasher.Verify(password, user.Password)) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        user.Restore(restoredAtUtc);
        await premiumActivation.ApplyAsync(user, requestedRoles: null, cancellationToken);
        UpgradePasswordHashIfNeeded(user, password);
        user.RecordAuthenticationActivity(restoredAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        await evaluations.EnqueueAsync(user.Id, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, restoredAtUtc));
    }

    public async Task<Result<UserEmailVerificationDeliveryModel?>> IssueEmailVerificationAsync(
        UserId userId,
        string tokenHash,
        DateTime expiresAtUtc,
        DateTime issuedAtUtc,
        TimeSpan resendCooldown,
        Func<string, CancellationToken, Task<bool>> tryReserveDeliveryAsync,
        CancellationToken cancellationToken = default) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UserEmailVerificationDeliveryModel?>(userResult.Error);
        }

        User user = userResult.Value;
        if (user.Email is null) {
            return Result.Failure<UserEmailVerificationDeliveryModel?>(UserErrors.EmailRequired);
        }
        if (user.IsEmailConfirmed) {
            return Result.Success<UserEmailVerificationDeliveryModel?>(value: null);
        }

        if ((user.EmailConfirmationSentAtUtc.HasValue && issuedAtUtc - user.EmailConfirmationSentAtUtc.Value < resendCooldown) ||
            !await tryReserveDeliveryAsync(user.Email, cancellationToken)) {
            return Result.Failure<UserEmailVerificationDeliveryModel?>(
                Errors.Validation.Invalid(
                    "EmailVerification",
                    "Verification email was sent recently. Please wait before requesting a new one."));
        }

        user.SetEmailConfirmationToken(new UserTokenIssue(
            TokenHash: tokenHash,
            ExpiresAtUtc: expiresAtUtc,
            IssuedAtUtc: issuedAtUtc));
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success<UserEmailVerificationDeliveryModel?>(new UserEmailVerificationDeliveryModel(
            user.Id.Value,
            user.Email,
            user.Language));
    }

    private async Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        Error? error = CurrentUserAccessPolicy.EnsureCanAccess(user);
        return error is not null ? Result.Failure<User>(error) : Result.Success(user!);
    }

    private void UpgradePasswordHashIfNeeded(User user, string password) {
        if (passwordHasher.NeedsRehash(user.Password)) {
            user.UpgradePasswordHash(passwordHasher.Hash(password));
        }
    }

    internal static UserAuthenticationPrincipalModel ToAuthenticationPrincipal(User user, DateTime authenticatedAtUtc) {
        (IReadOnlyCollection<string> roles, DateTime? accessTokenCapUtc) = UserAuthenticationPrivileges.Evaluate(
            user.GetRoleNames(), user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc, authenticatedAtUtc,
            user.PremiumAccessEndsAtUtc, user.ManualPremiumEndsAtUtc);
        return new UserAuthenticationPrincipalModel(
            user.Id,
            user.Email,
            roles,
            accessTokenCapUtc,
            user.ToModel(),
            user.SecurityVersion);
    }

    private static string? GetNormalizedEmail(string? email) {
        if (string.IsNullOrWhiteSpace(email)) {
            return null;
        }
        try {
            return EmailAddress.Create(email).Value;
        } catch (ArgumentException) {
            return null;
        }
    }

    private User CreatePasswordlessUser(string email) {
        string placeholderPassword = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var user = User.Create(email, passwordHasher.Hash(placeholderPassword), hasPassword: false);
        ApplyExternalUserGoals(user);
        return user;
    }

    private User CreateGoogleUser(UserGoogleAuthenticationModel identity) {
        User user = CreatePasswordlessUser(identity.Email);
        user.LinkGoogleIdentity(identity.Issuer, identity.Subject);
        ApplyGoogleProfile(user, identity);
        user.UpdatePersonalInfoChanges(new UserPersonalInfoChanges(
            FirstName: identity.FirstName,
            LastName: identity.LastName,
            BirthDate: FieldChanges.Unchanged<ProfileBirthDate>(),
            Gender: null,
            WeightKg: null,
            HeightCm: FieldChanges.Unchanged<ProfileHeightCm>()));
        return user;
    }

    private static void ApplyExternalUserGoals(User user) {
        user.UpdateGoals(new UserGoalUpdate(
            DailyCalorieTarget: 2000,
            ProteinTarget: 150,
            FatTarget: 65,
            CarbTarget: 200,
            FiberTarget: 28,
            WaterGoal: 2000));
    }

    private static void ApplyGoogleProfile(User user, UserGoogleAuthenticationModel identity) {
        if (!user.IsEmailConfirmed) {
            user.SetEmailConfirmed(isConfirmed: true);
        }

        if (!string.IsNullOrWhiteSpace(identity.Locale)) {
            string normalizedLanguage = LanguageCode.FromPreferred(identity.Locale).Value;
            if (!string.Equals(user.Language, normalizedLanguage, StringComparison.Ordinal)) {
                user.SetLanguage(normalizedLanguage);
            }
        }
    }
}
