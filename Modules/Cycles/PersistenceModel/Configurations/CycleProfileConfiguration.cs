using FoodDiary.Modules.Cycles.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Cycles.PersistenceModel.Configurations;

internal sealed class CycleProfileConfiguration : IEntityTypeConfiguration<CycleProfile> {
    public void Configure(EntityTypeBuilder<CycleProfile> builder) {
        builder.ToTable("CycleProfiles");
        // Episode overlap and predictions depend on all children, even when two edits touch different rows.
        builder.Property<uint>("xmin").IsRowVersion();

        builder.Property(e => e.Id).HasConversion(
            id => id.Value,
            value => new CycleProfileId(value));

        builder.Property(e => e.UserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.Mode).HasConversion<string>().HasMaxLength(64);
        builder.Property(e => e.Goal).HasConversion<string>().HasMaxLength(64);
        builder.Property(e => e.ReproductiveState).HasConversion<string>().HasMaxLength(64);
        builder.Property(e => e.Confidence).HasConversion<string>().HasMaxLength(32);
        builder.Property(e => e.TrackingStartDate).HasColumnType("date");
        builder.Property(e => e.AverageCycleLength).HasDefaultValue(28);
        builder.Property(e => e.AveragePeriodLength).HasDefaultValue(5);
        builder.Property(e => e.LutealLength).HasDefaultValue(14);
        builder.Property(e => e.Notes).HasMaxLength(1024);

        ConfigureRelationships(builder);
        ConfigureNavigations(builder);

        builder.HasIndex(e => e.UserId).IsUnique();
    }

    private static void ConfigureRelationships(EntityTypeBuilder<CycleProfile> builder) {
        builder.HasMany(profile => profile.DayNotes)
            .WithOne(note => note.CycleProfile)
            .HasForeignKey(note => note.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.Factors)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.BleedingEntries)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.SymptomEntries)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.FertilitySignals)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.MenstrualEpisodes)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.Consents)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasMany(e => e.PredictionRevisions)
            .WithOne(e => e.CycleProfile)
            .HasForeignKey(e => e.CycleProfileId)
            .OnDelete(DeleteBehavior.Cascade);
    }

    private static void ConfigureNavigations(EntityTypeBuilder<CycleProfile> builder) {
        builder.Navigation(e => e.DayNotes).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.Factors).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.BleedingEntries).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.SymptomEntries).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.FertilitySignals).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.MenstrualEpisodes).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.Consents).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.Navigation(e => e.PredictionRevisions).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}
