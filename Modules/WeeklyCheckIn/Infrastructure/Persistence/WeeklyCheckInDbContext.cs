using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Modules.WeeklyCheckIn.PersistenceModel;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyCheckIn.Infrastructure.Persistence;

public sealed class WeeklyCheckInDbContext(DbContextOptions<WeeklyCheckInDbContext> options) : DbContext(options) {
    public DbSet<WeeklyNutritionAnalysis> Reports => Set<WeeklyNutritionAnalysis>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.ApplyWeeklyCheckInPersistenceModel();
}
