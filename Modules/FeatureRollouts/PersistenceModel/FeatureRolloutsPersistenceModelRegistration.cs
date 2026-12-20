using FoodDiary.Modules.FeatureRollouts.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.FeatureRollouts.PersistenceModel;

public static class FeatureRolloutsPersistenceModelRegistration {
    public static ModelBuilder ApplyFeatureRolloutsPersistenceModel(this ModelBuilder modelBuilder) {
        modelBuilder.Entity<FeatureRollout>(entity => {
            entity.ToTable("FeatureRollouts", table =>
                table.HasCheckConstraint("CK_FeatureRollouts_Mode", "\"Mode\" IN ('Off', 'Testers', 'Everyone')"));
            entity.HasKey(x => x.Key);
            entity.Property(x => x.Key).HasMaxLength(100).ValueGeneratedNever();
            entity.Property(x => x.Mode).IsRequired().HasMaxLength(16);
        });
        modelBuilder.Entity<FeatureTester>(entity => {
            entity.ToTable("FeatureTesters");
            entity.HasKey(x => x.UserId);
            entity.Property(x => x.UserId).HasConversion(id => id.Value, value => new(value)).ValueGeneratedNever();
        });
        return modelBuilder;
    }
}
