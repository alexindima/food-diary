using FoodDiary.Modules.FeatureRollouts.Domain.Entities;
using FoodDiary.Modules.FeatureRollouts.PersistenceModel;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;

public sealed class FeatureRolloutsDbContext(DbContextOptions<FeatureRolloutsDbContext> options) : DbContext(options) {
    public DbSet<FeatureRollout> FeatureRollouts => Set<FeatureRollout>();
    public DbSet<FeatureTester> FeatureTesters => Set<FeatureTester>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.ApplyFeatureRolloutsPersistenceModel();
    }
}
