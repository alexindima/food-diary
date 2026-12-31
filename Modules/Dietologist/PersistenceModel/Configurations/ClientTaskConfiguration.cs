using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Dietologist.PersistenceModel.Configurations;

internal sealed class ClientTaskConfiguration : IEntityTypeConfiguration<ClientTask> {
    public void Configure(EntityTypeBuilder<ClientTask> builder) {
        builder.Property(task => task.Id)
            .HasConversion(id => id.Value, value => new ClientTaskId(value))
            .ValueGeneratedNever();

        builder.Property(task => task.DietologistUserId)
            .HasConversion(id => id.Value, value => new UserId(value));
        builder.Property(task => task.ClientUserId)
            .HasConversion(id => id.Value, value => new UserId(value));
        builder.Property(task => task.InvitationId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new DietologistInvitationId(value.Value) : null);
        builder.HasOne<DietologistInvitation>().WithMany()
            .HasForeignKey(task => task.InvitationId).OnDelete(DeleteBehavior.Restrict);
        builder.Property(task => task.RecommendationId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new RecommendationId(value.Value) : null);
        builder.HasOne<Recommendation>().WithMany()
            .HasForeignKey(task => task.RecommendationId).OnDelete(DeleteBehavior.SetNull);
        builder.Property(task => task.MealType).HasConversion<string>().HasMaxLength(16);
        builder.Property(task => task.LinkedMealId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new MealId(value.Value) : null);
        builder.HasIndex(task => new { task.ClientUserId, task.MealDate })
            .HasFilter("\"MealDate\" IS NOT NULL");
        builder.Property(task => task.Title).IsRequired().HasMaxLength(200);
        builder.Property(task => task.Details).HasMaxLength(2000);
        // The status alone can repeat after a completion and reopen. A reminder must not
        // invalidate a pending transition, so version the status independently of the row.
        builder.Property(task => task.Status).IsConcurrencyToken().HasConversion<string>().HasMaxLength(32);
        builder.Property(task => task.StatusChangedAtUtc).IsConcurrencyToken();

        builder.HasIndex(task => new { task.ClientUserId, task.CreatedOnUtc });
        builder.HasIndex(task => new { task.ClientUserId, task.DueAtUtc });
        builder.HasIndex(task => new { task.DietologistUserId, task.ClientUserId });
        builder.HasIndex(task => new { task.Status, task.DueAtUtc, task.DueReminderSentAtUtc });
    }
}
