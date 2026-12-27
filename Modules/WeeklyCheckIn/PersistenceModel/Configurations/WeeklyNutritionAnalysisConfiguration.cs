using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.WeeklyCheckIn.PersistenceModel.Configurations;

internal sealed class WeeklyNutritionAnalysisConfiguration : IEntityTypeConfiguration<WeeklyNutritionAnalysis> {
    public void Configure(EntityTypeBuilder<WeeklyNutritionAnalysis> builder) {
        builder.ToTable("WeeklyNutritionAnalyses", table => {
            table.HasCheckConstraint("CK_WeeklyNutritionAnalyses_Kind",
                """("Kind" = 'Trial' AND "Basis" = 'Trial') OR ("Kind" = 'Week' AND "Basis" IN ('ManualPremium', 'Premium'))""");
            table.HasCheckConstraint("CK_WeeklyNutritionAnalyses_Period",
                """("StartUtc" < "EndUtc" AND ("Basis" = 'Trial' OR EXTRACT(ISODOW FROM "LocalStart") = 1))""");
            table.HasCheckConstraint("CK_WeeklyNutritionAnalyses_TrialLink",
                """("TrialReportId" IS NOT NULL) = ("Status" = 'LinkedToTrial') AND ("TrialReportId" IS NULL OR "Basis" <> 'Trial')""");
        });
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.UserId).HasConversion(id => id.Value, value => new UserId(value));
        builder.Property(x => x.Kind).HasConversion<string>().HasMaxLength(8);
        builder.Property(x => x.Basis).HasConversion<string>().HasMaxLength(24);
        builder.Property(x => x.Status).HasConversion<string>().HasMaxLength(32);
        builder.Property(x => x.TimeZoneId).HasMaxLength(100);
        builder.Property(x => x.ConsentVersion).HasMaxLength(64);
        builder.Property(x => x.Language).HasMaxLength(8);
        builder.Property(x => x.FailureCode).HasMaxLength(64);
        builder.Property(x => x.DataVersion).HasMaxLength(128);
        builder.Property(x => x.PromptVersion).HasMaxLength(64);
        builder.Property(x => x.SchemaVersion).HasMaxLength(64);
        builder.Property(x => x.Model).HasMaxLength(128);
        builder.Property(x => x.VerifiedResultJson).HasColumnType("jsonb");
        builder.Property(x => x.FactsJson).HasColumnType("jsonb");
        builder.Property<uint>("xmin").IsRowVersion();
        builder.HasIndex(x => new { x.UserId, x.LocalStart }).IsUnique().HasFilter("\"Basis\" <> 'Trial'");
        builder.HasIndex(x => new { x.UserId, x.StartUtc }).IsUnique().HasFilter("\"Basis\" = 'Trial'");
        builder.HasIndex(x => new { x.Status, x.ScheduledAtUtc, x.Id });
        builder.HasOne<WeeklyNutritionAnalysis>().WithMany()
            .HasPrincipalKey(x => new { x.UserId, x.Id })
            .HasForeignKey(x => new { x.UserId, x.TrialReportId })
            .OnDelete(DeleteBehavior.NoAction);
    }
}
