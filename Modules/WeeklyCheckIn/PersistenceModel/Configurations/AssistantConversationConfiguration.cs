using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.WeeklyCheckIn.PersistenceModel.Configurations;

internal sealed class AssistantConversationConfiguration : IEntityTypeConfiguration<AssistantConversation> {
    public void Configure(EntityTypeBuilder<AssistantConversation> builder) {
        builder.ToTable("NutritionAssistantConversations");
        builder.HasKey(row => row.UserId);
        builder.Property(row => row.UserId).HasConversion(id => id.Value, value => new UserId(value)).ValueGeneratedNever();
        builder.Property(row => row.Revision).IsConcurrencyToken();
        builder.Property(row => row.Content).HasColumnType("jsonb");
        builder.Property(row => row.Allowance).HasColumnType("jsonb");
    }
}
