using FoodDiary.Modules.MealPlanning.PersistenceModel;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;

using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Modules.MealPlanning.Infrastructure.Persistence;

public sealed class MealPlanningDbContext(DbContextOptions<MealPlanningDbContext> options) : DbContext(options) {
    public DbSet<MealPlan> MealPlans => Set<MealPlan>();
    public DbSet<MealPlanDay> MealPlanDays => Set<MealPlanDay>();
    public DbSet<MealPlanMeal> MealPlanMeals => Set<MealPlanMeal>();
    public DbSet<MealPlanProduct> MealPlanProducts => Set<MealPlanProduct>();
    public DbSet<ShoppingList> ShoppingLists => Set<ShoppingList>();
    public DbSet<ShoppingListItem> ShoppingListItems => Set<ShoppingListItem>();
    public DbSet<ShoppingListItemSource> ShoppingListItemSources => Set<ShoppingListItemSource>();

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default) {
        try {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        } catch (DbUpdateException exception) when (exception.InnerException is PostgresException {
            SqlState: PostgresErrorCodes.UniqueViolation,
            SchemaName: "public",
            TableName: "ShoppingListItems",
            ConstraintName: "PK_ShoppingListItems",
        }) {
            // Client-generated IDs are global. Only the insert can reliably detect a concurrent claim.
            throw new DbUpdateConcurrencyException("The shopping list item identifier is already in use.", exception);
        }
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.ApplyMealPlanningPersistenceModel();
    }
}
