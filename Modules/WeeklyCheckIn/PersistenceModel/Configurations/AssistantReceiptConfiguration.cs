using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.WeeklyCheckIn.PersistenceModel.Configurations;

internal sealed class AssistantReceiptConfiguration : IEntityTypeConfiguration<AssistantReceipt> {
    public void Configure(EntityTypeBuilder<AssistantReceipt> builder) {
        builder.ToTable("NutritionAssistantReceipts");
        builder.HasKey(row => new { row.UserId, row.OperationId });
        builder.Property(row => row.UserId).HasConversion(id => id.Value, value => new UserId(value));
        builder.HasOne<AssistantConversation>().WithMany().HasForeignKey(row => row.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.HasIndex(row => new { row.UserId, row.ReservedAtUtc });
        builder.Property(row => row.PriceVersion).HasMaxLength(96);
        builder.Property(row => row.PromptVersion).HasMaxLength(128);
    }
}
