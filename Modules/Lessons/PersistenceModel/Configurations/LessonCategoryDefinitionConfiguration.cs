using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Lessons.PersistenceModel.Configurations;

internal sealed class LessonCategoryDefinitionConfiguration : IEntityTypeConfiguration<LessonCategoryDefinition> {
    public void Configure(EntityTypeBuilder<LessonCategoryDefinition> builder) {
        builder.HasKey(item => new { item.Locale, item.Category });
        builder.Property(item => item.Locale).HasMaxLength(10);
        builder.Property(item => item.Category)
            .HasConversion(value => value.ToString(), value => LessonCategory.Parse(value))
            .HasMaxLength(LessonCategory.MaximumLength);
        builder.Property(item => item.Label).HasMaxLength(128);
        builder.Property(item => item.Icon).HasMaxLength(32);
        builder.Property(item => item.Color).HasMaxLength(32);
    }
}
