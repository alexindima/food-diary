using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Meals.PersistenceModel.Configurations.Meals;

internal sealed class MealConfiguration : IEntityTypeConfiguration<Meal> {
    public void Configure(EntityTypeBuilder<Meal> builder) {
        builder.Property<uint>("xmin").IsRowVersion();

        builder.Property(e => e.Id)
            .HasConversion(
                id => id.Value,
                value => new MealId(value))
            .ValueGeneratedNever();

        builder.Property(e => e.UserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.ImageAssetId).HasConversion(
            id => id.HasValue ? id.Value.Value : (Guid?)null,
            value => value.HasValue ? new ImageAssetId(value.Value) : null);

        builder.Property(e => e.IsNutritionAutoCalculated).HasDefaultValue(value: true);

        builder.HasIndex(e => new { e.UserId, e.Date, e.CreatedOnUtc });
        builder.HasIndex(e => new { e.UserId, e.SourcePlanDate, e.SourcePlanMealId })
            .IsUnique()
            .HasFilter("\"SourcePlanMealId\" IS NOT NULL");

        builder.HasMany(e => e.AiSessions)
            .WithOne(s => s.Meal)
            .HasForeignKey(s => s.MealId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.Navigation(e => e.AiSessions)
            .UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}
