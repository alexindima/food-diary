using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Fasting.PersistenceModel.Configurations;

internal sealed class FastingOccurrenceConfiguration : IEntityTypeConfiguration<FastingOccurrence> {
    public void Configure(EntityTypeBuilder<FastingOccurrence> builder) {
        builder.ToTable("FastingOccurrences");

        builder.Property(occurrence => occurrence.Id)
            .HasConversion(id => id.Value, value => new FastingOccurrenceId(value));

        builder.Property(occurrence => occurrence.PlanId)
            .HasConversion(id => id.Value, value => new FastingPlanId(value));

        builder.Property(occurrence => occurrence.UserId)
            .HasConversion(id => id.Value, value => new UserId(value));

        builder.Property(occurrence => occurrence.Kind)
            .HasConversion<string>()
            .HasMaxLength(24);

        builder.Property(occurrence => occurrence.Status)
            .IsConcurrencyToken()
            .HasConversion<string>()
            .HasMaxLength(16);

        builder.Property(occurrence => occurrence.NotificationsProcessedThroughUtc)
            .IsConcurrencyToken();

        // A user can change the due notifications without ending the session.
        // Reject a stale scheduler batch together with its push outbox entries.
        builder.Property(occurrence => occurrence.AddedTargetHours)
            .IsConcurrencyToken();

        // A duration can return to its previous value between a read and a write.
        builder.Property(occurrence => occurrence.DurationRevision)
            .HasDefaultValue(0)
            .IsConcurrencyToken();

        builder.Property(occurrence => occurrence.CheckInAtUtc)
            .IsConcurrencyToken();

        builder.Property(occurrence => occurrence.Notes)
            .HasMaxLength(500);

        builder.Property(occurrence => occurrence.Symptoms)
            .HasMaxLength(200);

        builder.Property(occurrence => occurrence.CheckInNotes)
            .HasMaxLength(500);

        builder.HasIndex(occurrence => occurrence.PlanId);
        builder.HasIndex(occurrence => occurrence.UserId);
        builder.HasIndex(occurrence => new { occurrence.UserId, occurrence.Status });
        builder.HasIndex(occurrence => new { occurrence.UserId, occurrence.StartedAtUtc });
        builder.HasIndex(occurrence => occurrence.StartedAtUtc)
            .HasDatabaseName("IX_FastingOccurrences_StartedAtUtc_Active")
            .HasFilter("\"Status\" = 'Active'");
        builder.HasIndex(occurrence => new { occurrence.PlanId, occurrence.SequenceNumber })
            .IsUnique();

        builder.HasOne(occurrence => occurrence.Plan)
            .WithMany()
            .HasForeignKey(occurrence => occurrence.PlanId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
