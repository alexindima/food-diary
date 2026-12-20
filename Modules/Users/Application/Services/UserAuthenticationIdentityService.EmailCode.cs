using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Services;

internal sealed partial class UserAuthenticationIdentityService {
    public async Task<UserEmailLoginTargetModel?> GetEmailLoginTargetAsync(
        string email,
        CancellationToken cancellationToken = default) {
        string? normalized = GetNormalizedEmail(email);
        if (normalized is null) {
            return null;
        }

        EmailLoginAccount? owner = await emailLoginAccounts.FindAsync(normalized, cancellationToken);
        return owner switch {
            null => new UserEmailLoginTargetModel(normalized, Language: null, UserId: null, SecurityVersion: 0),
            { IsEligible: true } => new UserEmailLoginTargetModel(normalized, owner.Language, owner.Id, owner.SecurityVersion),
            _ => null,
        };
    }

    public async Task<Result<UserAuthenticationPrincipalModel>> AuthenticateEmailCodeAsync(
        UserEmailLoginTargetModel target,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) {
        if (target.UserId is { } ownerId) {
            await emailLoginAccounts.LockAsync(ownerId, cancellationToken);
        }

        // The mailbox may have changed owners, been registered, or lost eligibility since the code was sent.
        UserEmailLoginTargetModel? current = await GetEmailLoginTargetAsync(target.Email, cancellationToken);
        if (current is null || current.UserId != target.UserId || current.SecurityVersion != target.SecurityVersion) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        if (current.UserId is not { } userId) {
            User registered = CreatePasswordlessUser(current.Email);
            registered.SetLanguage(LanguageCode.FromPreferred(target.Language).Value);
            registered.CompleteEmailVerification();
            registered.RecordAuthenticationActivity(authenticatedAtUtc);
            await userWriteRepository.AddAsync(registered, cancellationToken);
            return Result.Success(ToAuthenticationPrincipal(registered, authenticatedAtUtc));
        }

        User? user = await userLookupRepository.GetByIdIncludingDeletedAsync(userId, cancellationToken);
        if (user is null || user.Id != userId || user.SecurityVersion != current.SecurityVersion ||
            !string.Equals(user.Email, current.Email, StringComparison.Ordinal)) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
    }
}
