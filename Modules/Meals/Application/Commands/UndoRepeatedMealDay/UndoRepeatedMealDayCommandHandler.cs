using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Queries.ReadMealFavoriteIds;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.UndoRepeatedMealDay;

public sealed class UndoRepeatedMealDayCommandHandler(
    ICurrentUserAccessService access,
    IMealDayRepeatStore store,
    IMealWriteRepository writes,
    IMealDayUndoProtector undo,
    ISender sender,
    TimeProvider clock) : ICommandHandler<UndoRepeatedMealDayCommand, Result<int>> {
    public async Task<Result<int>> Handle(UndoRepeatedMealDayCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, access, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<int>(owner.Error);
        }
        if (string.IsNullOrWhiteSpace(command.UndoToken) || command.UndoToken.Length > 16_384) {
            return Result.Failure<int>(Errors.Validation.Invalid(nameof(command.UndoToken), "Invalid undo token."));
        }

        MealDayUndoReceipt? receipt = undo.Unprotect(owner.Value, command.UndoToken);
        if (receipt is null || receipt.ExpiresUtc <= clock.GetUtcNow().UtcDateTime ||
            receipt.Entries is not { Count: > 0 and <= 50 }) {
            return Result.Failure<int>(MealErrors.Changed());
        }

        var versions = receipt.Entries.ToDictionary(entry => entry.Id, entry => entry.Revision);
        MealId[] ids = [.. versions.Keys];
        IReadOnlyList<Meal>? copies = await store.LockForUndoAsync(owner.Value, ids, cancellationToken);
        // Validate the whole batch under lock, including expiry after a possible wait.
        if (copies is null || copies.Count != versions.Count || receipt.ExpiresUtc <= clock.GetUtcNow().UtcDateTime ||
            copies.Any(meal => meal.UserId != owner.Value || !versions.TryGetValue(meal.Id, out string? revision) ||
                !string.Equals(revision, meal.GetEditRevision(), StringComparison.Ordinal))) {
            return Result.Failure<int>(MealErrors.Changed());
        }

        // Favorites are separate from the meal edit revision. Do not remove a copy
        // that the user has since saved to favorites, even if its recipe is unchanged.
        var query = new ReadMealFavoriteIdsQuery(owner.Value, ids);
        if ((await sender.Send(query, cancellationToken)).Count != 0 || receipt.ExpiresUtc <= clock.GetUtcNow().UtcDateTime) {
            return Result.Failure<int>(MealErrors.Changed());
        }

        foreach (Meal meal in copies) {
            await writes.DeleteAsync(meal, cancellationToken);
        }
        return Result.Success(copies.Count);
    }
}
