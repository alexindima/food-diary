using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Access.Contracts.Common;

public static class CurrentUserAccessResolver {
    public static async Task<Result<UserId>> ResolveAsync(
        Guid? userId,
        ICurrentUserAccessService currentUserAccessService,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(userId);
        if (userIdResult.IsFailure) {
            return userIdResult;
        }

        Error? accessError = await currentUserAccessService
            .EnsureCanAccessAsync(userIdResult.Value, cancellationToken);
        return accessError is null
            ? userIdResult
            : Result.Failure<UserId>(accessError);
    }

    public static async Task<Result<UserId>> ResolveAsync(
        UserId userId,
        ICurrentUserAccessService currentUserAccessService,
        CancellationToken cancellationToken) {
        Error? accessError = await currentUserAccessService
            .EnsureCanAccessAsync(userId, cancellationToken);
        return accessError is null
            ? Result.Success(userId)
            : Result.Failure<UserId>(accessError);
    }

    /// <summary>
    /// Resolve access and data in a single owner projection. The reader must enforce the
    /// same persisted active, non-deleted predicate as EnsureCanAccessAsync.
    /// </summary>
    public static async Task<Result<T>> ResolveAsync<T>(
        Guid? userId,
        Func<UserId, CancellationToken, Task<Result<T>>> readAccessibleAsync,
        Func<T, Guid> ownerId,
        CancellationToken cancellationToken,
        Error? ownerMismatch = null) {
        Result<UserId> parsed = UserIdParser.Parse(userId);
        if (parsed.IsFailure) {
            return Result.Failure<T>(parsed.Error);
        }
        Result<T> result = await readAccessibleAsync(parsed.Value, cancellationToken);
        return result.IsFailure || ownerId(result.Value) == parsed.Value.Value
            ? result
            : Result.Failure<T>(ownerMismatch ?? AuthenticationErrors.InvalidToken);
    }

    public static Result<T> ToFailure<T>(Result<UserId> userIdResult) =>
        UserIdParser.ToFailure<T>(userIdResult);
}
