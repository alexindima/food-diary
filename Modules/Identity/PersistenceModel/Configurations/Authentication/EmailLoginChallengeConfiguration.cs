using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Identity.PersistenceModel.Configurations.Authentication;

internal sealed class EmailLoginChallengeConfiguration : IEntityTypeConfiguration<EmailLoginChallenge> {
    public void Configure(EntityTypeBuilder<EmailLoginChallenge> builder) {
        builder.ToTable("EmailLoginChallenges");
        builder.HasKey(row => row.EmailHash);
        builder.Property(row => row.EmailHash).HasMaxLength(64).ValueGeneratedNever();
        builder.HasIndex(row => row.WindowEndsAtUtc);
    }
}
