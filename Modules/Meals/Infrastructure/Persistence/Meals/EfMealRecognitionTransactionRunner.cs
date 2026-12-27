using FoodDiary.Modules.Meals.Contracts.Common;
using NpgsqlTypes;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Npgsql;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

public sealed class EfMealRecognitionTransactionRunner(
    IModuleTransactionCoordinator coordinator,
    MealsDbContext meals,
    IUnitOfWork unitOfWork) : IMealRecognitionTransactionRunner {
    public async Task<T> ExecuteSerializedAsync<T>(UserId userId, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(operation);
        if (userId.Value == Guid.Empty) {
            throw new ArgumentException("A meal recognition transaction requires an owner.", nameof(userId));
        }
        return await coordinator.ExecuteAsync(async (transaction, token) => {
            await AcquireLockAsync(userId, transaction, token);
            return await operation(token);
        }, cancellationToken);
    }

    public async Task LockOperationAsync(Guid recognitionId, CancellationToken cancellationToken) {
        // Matches FoodRecognitionJobStore admission, held through the receipt commit across all owners.
        var transaction = (NpgsqlTransaction)(coordinator.CurrentTransaction ??
            throw new InvalidOperationException("A recognition operation requires an active transaction."));
        var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@recognition, @seed))",
            transaction.Connection, transaction);
        await using (command) {
            command.Parameters.AddWithValue("recognition", NpgsqlDbType.Text, MealRecognitionOperationKey.Format(recognitionId));
            command.Parameters.AddWithValue("seed", NpgsqlDbType.Bigint, MealRecognitionOperationKey.Seed);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    public async Task<uint> FlushCreatedMealAsync(MealId mealId, UserId userId, CancellationToken cancellationToken = default) {
        if (coordinator.CurrentTransaction is null) {
            throw new InvalidOperationException("A meal receipt must be captured inside its creation transaction.");
        }
        EntityEntry<Meal>? entry = meals.ChangeTracker.Entries<Meal>()
            .SingleOrDefault(candidate => candidate.Entity.Id == mealId && candidate.Entity.UserId == userId);
        if (entry is null || entry.State != EntityState.Added) {
            throw new InvalidOperationException("Only the new owned meal can be flushed for a creation receipt.");
        }
        await unitOfWork.SaveChangesAsync(cancellationToken);
        return entry.Property<uint>("xmin").CurrentValue;
    }

    private static async Task AcquireLockAsync(UserId userId, DbTransaction transaction, CancellationToken cancellationToken) {
        var postgresTransaction = (NpgsqlTransaction)transaction;
        var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@serialization_key, 0))",
            postgresTransaction.Connection, postgresTransaction);
        await using (command) {
            command.Parameters.AddWithValue("serialization_key", NpgsqlDbType.Text, $"meal-recognition:{userId.Value:N}");
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }
}
