using Npgsql;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Meals.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class MealRecognitionReceiptIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Receipt_SurvivesMealDeletion_ButIsRemovedWithOwner() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"receipt-{Guid.NewGuid():N}@example.com", "hash");
        DateTime now = DateTime.UtcNow;
        var meal = Meal.Create(user.Id, now);
        context.AddRange(user, meal);
        await context.SaveChangesAsync();
        uint version = context.Entry(meal).Property<uint>("xmin").CurrentValue;
        const string fingerprint = "v1:0b9d60b63484483a489ad0a596a5e2f8a06fa9874c1da3244010c0ae63148ad7";
        var receipt = MealRecognitionReceipt.Create(Guid.NewGuid(), user.Id, Guid.NewGuid(), meal.Id,
            version, now, now, TimeSpan.FromHours(24), fingerprint);
        context.Add(receipt);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        await context.Meals.Where(entry => entry.Id == meal.Id).ExecuteDeleteAsync();
        MealRecognitionReceipt persisted = await context.Set<MealRecognitionReceipt>().SingleAsync(entry => entry.OperationId == receipt.OperationId);
        Assert.Equal(fingerprint, persisted.ConfirmationFingerprint);
        Assert.Equal(version, persisted.MealVersion);
        Assert.Equal(MealRecognitionUndoResult.AlreadyDeleted, persisted.TryUndo(currentMealVersion: null, DateTime.UtcNow));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        Assert.NotNull((await context.Set<MealRecognitionReceipt>().SingleAsync(entry => entry.OperationId == receipt.OperationId)).UndoneAtUtc);

        await context.Users.Where(entry => entry.Id == user.Id).ExecuteDeleteAsync();
        Assert.False(await context.Set<MealRecognitionReceipt>().AnyAsync(entry => entry.OperationId == receipt.OperationId));
    }

    [RequiresDockerFact]
    public async Task Recognition_CannotBeSavedUnderAnotherOperationForSameOwner() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"receipt-unique-{Guid.NewGuid():N}@example.com", "hash");
        DateTime now = DateTime.UtcNow;
        var meal = Meal.Create(user.Id, now);
        context.AddRange(user, meal);
        await context.SaveChangesAsync();
        uint version = context.Entry(meal).Property<uint>("xmin").CurrentValue;
        var recognitionId = Guid.NewGuid();
        context.Add(MealRecognitionReceipt.Create(Guid.NewGuid(), user.Id, recognitionId, meal.Id,
            version, now, now, TimeSpan.FromHours(24)));
        await context.SaveChangesAsync();
        context.Add(MealRecognitionReceipt.Create(Guid.NewGuid(), user.Id, recognitionId, meal.Id,
            version, now, now, TimeSpan.FromHours(24)));

        DbUpdateException error = await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync());
        PostgresException postgresError = Assert.IsType<PostgresException>(error.InnerException);
        Assert.Equal(PostgresErrorCodes.UniqueViolation, postgresError.SqlState);
        Assert.Equal("IX_MealRecognitionReceipts_UserId_RecognitionId", postgresError.ConstraintName);
    }
}
