using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Lessons.PersistenceModel.Configurations;

internal sealed class NutritionLessonConfiguration : IEntityTypeConfiguration<NutritionLesson> {
    public void Configure(EntityTypeBuilder<NutritionLesson> builder) {
        builder.Property(e => e.Id).HasConversion(
            id => id.Value,
            value => new NutritionLessonId(value));

        builder.Property(e => e.IsPublished).HasDefaultValue(value: true);

        builder.Property(e => e.Title).HasMaxLength(256);
        builder.Property(e => e.Content).HasMaxLength(65536);
        builder.Property(e => e.Summary).HasMaxLength(512);
        builder.Property(e => e.Locale).HasMaxLength(10);

        builder.Property(e => e.Category)
            .HasConversion(value => value.ToString(), value => LessonCategory.Parse(value))
            .HasMaxLength(LessonCategory.MaximumLength);

        builder.Property(e => e.Difficulty)
            .HasConversion<string>()
            .HasMaxLength(16);

        builder.HasIndex(e => new { e.Locale, e.Category });
    }
}
