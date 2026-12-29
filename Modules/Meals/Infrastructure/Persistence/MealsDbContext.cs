using FoodDiary.Modules.Meals.PersistenceModel;
using FoodDiary.Modules.Meals.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence;

public sealed class MealsDbContext(DbContextOptions<MealsDbContext> options) : DbContext(options) {
    public DbSet<Meal> Meals => Set<Meal>();
    public DbSet<MealItem> MealItems => Set<MealItem>();
    public DbSet<MealAiSession> MealAiSessions => Set<MealAiSession>();
    public DbSet<MealAiItem> MealAiItems => Set<MealAiItem>();
    public DbSet<MealRecognitionReceipt> MealRecognitionReceipts => Set<MealRecognitionReceipt>();

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default) {
        try {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        } catch (DbUpdateException exception) when (exception.InnerException is PostgresException {
            SqlState: PostgresErrorCodes.UniqueViolation,
            TableName: "Meals",
            ConstraintName: "IX_Meals_UserId_SourcePlanDate_SourcePlanMealId",
        }) {
            throw new DbUpdateConcurrencyException("This plan meal has already been recorded.", exception);
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.ApplyMealsPersistenceModel();
}
