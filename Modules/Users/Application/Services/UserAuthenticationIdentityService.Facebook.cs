using System.Security.Cryptography;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Services;

internal sealed partial class UserAuthenticationIdentityService {
    public async Task<Result<UserAuthenticationPrincipalModel>> AuthenticateFacebookAsync(
        UserFacebookAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken = default) {
        if (!HasValidFacebookIdentity(identity)) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        User? user = await facebookIdentityRepository.GetByFacebookIdentityIncludingDeletedAsync(
            identity.AppId, identity.Subject, cancellationToken);
        if (user is null) {
            return await RegisterFacebookAsync(identity, authenticatedAtUtc, cancellationToken);
        }
        if (user.DeletedAt is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.AccountDeleted);
        }
        if (!user.IsActive || user.MustChangePassword) {
            return Result.Failure<UserAuthenticationPrincipalModel>(AuthenticationErrors.InvalidCredentials);
        }

        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc));
    }

    private async Task<Result<UserAuthenticationPrincipalModel>> RegisterFacebookAsync(
        UserFacebookAuthenticationModel identity,
        DateTime authenticatedAtUtc,
        CancellationToken cancellationToken) {
        string? email = GetFacebookEmail(identity.Email);
        if (email is null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.FacebookEmailRequired);
        }
        if (await userLookupRepository.GetByEmailIncludingDeletedAsync(email, cancellationToken) is not null) {
            return Result.Failure<UserAuthenticationPrincipalModel>(UserAuthenticationErrors.FacebookAccountLinkRequired);
        }

        string placeholderPassword = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        var user = User.CreateFacebook(email, passwordHasher.Hash(placeholderPassword), identity.AppId, identity.Subject);
        ApplyExternalUserGoals(user);
        user.UpdatePersonalInfoChanges(new UserPersonalInfoChanges(
            Username: null, identity.FirstName, identity.LastName, FieldChanges.Unchanged<ProfileBirthDate>(),
            Gender: null, WeightKg: null, HeightCm: FieldChanges.Unchanged<ProfileHeightCm>()));
        UserEmailVerificationDeliveryModel? delivery = null;
        if (identity.EmailVerificationTokenHash is { } tokenHash && identity.EmailVerificationExpiresAtUtc is { } expiresAtUtc) {
            user.SetEmailConfirmationToken(new UserTokenIssue(tokenHash, expiresAtUtc, authenticatedAtUtc));
            delivery = new UserEmailVerificationDeliveryModel(user.Id.Value, email, user.Language);
        }
        user.RecordAuthenticationActivity(authenticatedAtUtc);
        await userWriteRepository.AddAsync(user, cancellationToken);
        return Result.Success(ToAuthenticationPrincipal(user, authenticatedAtUtc) with { EmailVerificationDelivery = delivery });
    }

    public async Task<Result<UserModel>> LinkFacebookAsync(
        UserId userId,
        UserFacebookAuthenticationModel identity,
        CancellationToken cancellationToken = default) {
        Result<User> account = await GetAccessibleUserAsync(userId, cancellationToken);
        if (account.IsFailure) {
            return Result.Failure<UserModel>(account.Error);
        }
        User user = account.Value;
        if (!HasValidFacebookIdentity(identity) || user.MustChangePassword) {
            return Result.Failure<UserModel>(AuthenticationErrors.InvalidCredentials);
        }
        if (!user.IsEmailConfirmed || user.Email is null) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.EmailVerificationRequired);
        }
        string? email = GetFacebookEmail(identity.Email);
        if (email is null) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.FacebookEmailRequired);
        }
        if (!string.Equals(user.Email, email, StringComparison.OrdinalIgnoreCase)) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.FacebookAccountMismatch);
        }
        if (user.FacebookSubject is not null) {
            return string.Equals(user.FacebookAppId, identity.AppId, StringComparison.Ordinal) &&
                   string.Equals(user.FacebookSubject, identity.Subject, StringComparison.Ordinal)
                ? Result.Success(user.ToModel())
                : Result.Failure<UserModel>(UserAuthenticationErrors.FacebookAccountMismatch);
        }
        User? owner = await facebookIdentityRepository.GetByFacebookIdentityIncludingDeletedAsync(
            identity.AppId, identity.Subject, cancellationToken);
        if (owner is not null && owner.Id != userId) {
            return Result.Failure<UserModel>(UserAuthenticationErrors.FacebookAlreadyLinked);
        }

        user.LinkFacebookIdentity(identity.AppId, identity.Subject);
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(user.ToModel());
    }

    private static bool HasValidFacebookIdentity(UserFacebookAuthenticationModel identity) =>
        identity.AppId is { Length: > 0 and <= 200 } && identity.Subject is { Length: > 0 and <= 255 } &&
        !identity.AppId.Any(char.IsWhiteSpace) && !identity.Subject.Any(char.IsWhiteSpace) &&
        !identity.AppId.Any(char.IsControl) && !identity.Subject.Any(char.IsControl);

    private static string? GetFacebookEmail(string? email) {
        if (string.IsNullOrWhiteSpace(email)) {
            return null;
        }
        try {
            return EmailAddress.Create(email).Value;
        } catch (ArgumentException) {
            return null;
        }
    }
}
