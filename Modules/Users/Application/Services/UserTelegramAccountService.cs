using FoodDiary.Domain.Primitives;
using System.Security.Cryptography;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Services;

internal sealed class UserTelegramAccountService(
    IUserLookupRepository userLookupRepository,
    IUserWriteRepository userWriteRepository,
    IUserSessionRevocationService sessionRevocationService,
    IPasswordHasher passwordHasher,
    TimeProvider timeProvider,
    IUserPremiumTrialStore trials) : IUserTelegramAccountService {
    public async Task<Result<bool>> IsRegisteredAsync(long telegramUserId, CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository.GetByTelegramUserIdIncludingDeletedAsync(telegramUserId, cancellationToken);
        if (user is null) {
            return Result.Success(value: false);
        }
        Error? error = CurrentUserAccessPolicy.EnsureCanAccess(user);
        return error is null ? Result.Success(value: true) : Result.Failure<bool>(error);
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> RegisterAsync(
        UserTelegramRegistrationModel registration,
        CancellationToken cancellationToken = default) {
        User? existing = await userLookupRepository
            .GetByTelegramUserIdIncludingDeletedAsync(registration.TelegramUserId, cancellationToken);
        if (existing is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserErrors.TelegramAlreadyLinked);
        }

        string inaccessiblePassword = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        bool trialRedeemed = await trials.HasRedeemedTelegramAsync(registration.TelegramUserId, cancellationToken);
        var user = User.CreateTelegram(registration.TelegramUserId, passwordHasher.Hash(inaccessiblePassword), trialRedeemed);
        if (registration.OidcIssuer is not null && registration.OidcSubject is not null) {
            user.BindTelegramOidcIdentity(registration.OidcIssuer, registration.OidcSubject);
        }
        user.SetLanguage(LanguageCode.FromPreferred(registration.Language).Value);
        user.SetTimeZone(registration.TimeZoneId);
        user.UpdatePersonalInfoChanges(new UserPersonalInfoChanges(
            FirstName: registration.FirstName, LastName: registration.LastName, BirthDate: FieldChanges.Unchanged<ProfileBirthDate>(),
            Gender: null, WeightKg: null, HeightCm: FieldChanges.Unchanged<ProfileHeightCm>()));
        user.UpdateGoals(new UserGoalUpdate(
            DailyCalorieTarget: 2000,
            ProteinTarget: 150,
            FatTarget: 65,
            CarbTarget: 200,
            FiberTarget: 28,
            WaterGoal: 2000));
        user.RecordAuthenticationActivity(registration.RegisteredAtUtc);
        await userWriteRepository.AddAsync(user, cancellationToken);
        return Result.Success(UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, registration.RegisteredAtUtc));
    }

    public async Task<Result> BindOidcIdentityAsync(UserId userId, long telegramUserId, string issuer, string subject,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        Error? error = CurrentUserAccessPolicy.EnsureCanAccess(user);
        if (error is not null) {
            return Result.Failure(error);
        }
        if (user!.TelegramUserId != telegramUserId ||
            (user.TelegramOidcIssuer is not null && !string.Equals(user.TelegramOidcIssuer, issuer, StringComparison.Ordinal)) ||
            (user.TelegramOidcSubject is not null && !string.Equals(user.TelegramOidcSubject, subject, StringComparison.Ordinal))) {
            return Result.Failure(UserErrors.TelegramAlreadyLinked);
        }
        user.BindTelegramOidcIdentity(issuer, subject);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success();
    }

    public Task<Result<UserAuthenticationPrincipalModel>> DisconnectAsync(UserId userId, long securityVersion, CancellationToken cancellationToken = default) =>
        UnlinkCoreAsync(userId, expectedTelegramUserId: null, securityVersion, cancellationToken);

    public async Task<Result> UnlinkAsync(UserId userId, long telegramUserId, long securityVersion, CancellationToken cancellationToken = default) =>
        await UnlinkCoreAsync(userId, telegramUserId, securityVersion, cancellationToken);

    private async Task<Result<UserAuthenticationPrincipalModel>> UnlinkCoreAsync(UserId userId, long? expectedTelegramUserId, long securityVersion,
        CancellationToken cancellationToken) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        Error? error = CurrentUserAccessPolicy.EnsureCanAccess(user);
        if (error is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(error);
        }
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        if (!user!.TelegramUserId.HasValue) {
            return expectedTelegramUserId.HasValue
                ? Result.Success(UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, now))
                : Result.Failure<UserAuthenticationPrincipalModel>(TelegramProofStale);
        }
        if ((expectedTelegramUserId.HasValue && user.TelegramUserId != expectedTelegramUserId) || user.SecurityVersion != securityVersion) {
            return Result.Failure<UserAuthenticationPrincipalModel>(TelegramProofStale);
        }
        bool hasPasswordLogin = user.HasPassword && user.Email is not null && user.IsEmailConfirmed;
        bool hasGoogleLogin = user.GoogleIssuer is not null && user.GoogleSubject is not null;
        if (!hasPasswordLogin && !hasGoogleLogin) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserErrors.LastSignInMethod);
        }

        user.UnlinkTelegram();
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        await sessionRevocationService.RevokeAllAsync(userId, now, cancellationToken);
        return Result.Success(UserAuthenticationIdentityService.ToAuthenticationPrincipal(user, now));
    }

    private static readonly Error TelegramProofStale = new("Authentication.TelegramProofStale", "Confirm the current Telegram account again.", ErrorKind.Conflict);

    public async Task<Result> AddVerifiedEmailAsync(
        UserId userId, string email, long securityVersion, CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        Error? error = CurrentUserAccessPolicy.EnsureCanAccess(user);
        if (error is not null) {
            return Result.Failure(error);
        }
        if (user!.SecurityVersion != securityVersion || !user.TelegramUserId.HasValue) {
            return Result.Failure(new Error("Authentication.TelegramProofStale", "Confirm the current Telegram account again.", ErrorKind.Conflict));
        }
        if (user.Email is not null) {
            return Result.Failure(UserErrors.EmailAlreadyExists);
        }
        User? owner = await userLookupRepository.GetByEmailIncludingDeletedAsync(email, cancellationToken);
        if (owner is not null) {
            return Result.Failure(UserErrors.EmailAlreadyExists);
        }

        user.AddVerifiedEmail(email);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        await sessionRevocationService.RevokeAllAsync(
            userId, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);
        return Result.Success();
    }
}
