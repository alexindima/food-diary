using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Users.PersistenceModel.Persistence.Configurations.Users;

internal sealed class WeeklyAnalysisWindowConfiguration : IEntityTypeConfiguration<WeeklyAnalysisWindow> {
    public void Configure(EntityTypeBuilder<WeeklyAnalysisWindow> builder) {
        builder.ToTable("UserWeeklyAnalysisWindows");
        builder.Property(x => x.UserId).HasConversion(id => id.Value, value => new UserId(value));
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        builder.Property(x => x.TimeZoneId).HasMaxLength(100);
        builder.HasIndex(x => x.UserId).IsUnique().HasFilter("\"UntilUtc\" IS NULL");
        builder.HasIndex(x => new { x.UserId, x.ConsentId, x.FromUtc, x.Id });
    }
}
