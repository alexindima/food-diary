using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.BodyMetrics.PersistenceModel.Configurations;

internal sealed class WaistEntryConfiguration : IEntityTypeConfiguration<WaistEntry> {
    public void Configure(EntityTypeBuilder<WaistEntry> builder) {
        builder.Property<uint>("xmin").IsRowVersion();
        builder.Property(e => e.Id).HasConversion(
            id => id.Value,
            value => new WaistEntryId(value));

        builder.Property(e => e.UserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.Date)
            .HasColumnType("date");

        builder.HasIndex(e => new { e.UserId, e.Date }).IsUnique();
    }
}
