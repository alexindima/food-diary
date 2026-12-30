using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

internal sealed class MealDayRepeatStore(
    MealsDbContext context, IModuleTransactionCoordinator coordinator,
    Func<CancellationToken, Task> synchronizeTransactionAsync) : IMealDayRepeatStore {
    public Task<IReadOnlyList<Meal>?> LockForRepeatAsync(UserId owner, IReadOnlyCollection<MealId> selected,
        DateTime targetStartUtc, DateTime targetEndUtc, CancellationToken cancellationToken) =>
        LockAsync(owner, selected, targetStartUtc, targetEndUtc, track: false, cancellationToken);

    public Task<IReadOnlyList<Meal>?> LockForUndoAsync(UserId owner, IReadOnlyCollection<MealId> created,
        CancellationToken cancellationToken) =>
        LockAsync(owner, created, DateTime.UnixEpoch, DateTime.UnixEpoch, track: true, cancellationToken);

    private async Task<IReadOnlyList<Meal>?> LockAsync(UserId owner, IReadOnlyCollection<MealId> selected,
        DateTime startUtc, DateTime endUtc, bool track, CancellationToken cancellationToken) {
        var transaction = (NpgsqlTransaction)(coordinator.CurrentTransaction ??
            throw new InvalidOperationException("Repeating meals requires an atomic command."));
        await synchronizeTransactionAsync(cancellationToken);
        // This lock covers even an empty destination. Read its rows in the next statement,
        // after a competing repeat has committed, regardless of the HTTP idempotency key.
        await using (var gate = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtextextended(@owner, 0))", transaction.Connection, transaction)) {
            gate.Parameters.AddWithValue("owner", NpgsqlDbType.Text, $"meal-day-repeat:{owner.Value:N}");
            await gate.ExecuteNonQueryAsync(cancellationToken);
        }

        Guid[] ids = [.. selected.Select(id => id.Value)];
        MealId[] locked = await context.Meals.FromSql($"""
                SELECT m.*, m.xmin FROM "Meals" AS m
                WHERE m."UserId" = {owner.Value}
                  AND (m."Id" = ANY({ids}) OR (m."Date" >= {startUtc} AND m."Date" < {endUtc}))
                ORDER BY m."Id" LIMIT {PaginationPolicy.MaxCollectionSize + 1} FOR UPDATE
                """).AsNoTracking().Select(meal => meal.Id).ToArrayAsync(cancellationToken);
        if (locked.Length > PaginationPolicy.MaxCollectionSize) {
            return null;
        }

        IQueryable<Meal> owned = context.Meals
            .Where(meal => meal.UserId == owner && Enumerable.Contains(locked, meal.Id));
        int children = await owned.SumAsync(meal =>
            meal.Items.Count + meal.AiSessions.Count + meal.AiSessions.Sum(session => session.Items.Count), cancellationToken);
        if (children > MealRepository.MaximumDiaryChildren) {
            return null;
        }

        return await MealRepository.IncludeMealGraph(track ? owned.AsTracking() : owned.AsNoTracking())
            .OrderBy(meal => meal.Id).ToListAsync(cancellationToken);
    }
}
