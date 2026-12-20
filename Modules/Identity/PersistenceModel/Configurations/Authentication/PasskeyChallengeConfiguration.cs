using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Identity.PersistenceModel.Configurations.Authentication;

internal sealed class PasskeyChallengeConfiguration : IEntityTypeConfiguration<PasskeyChallenge> {
    public void Configure(EntityTypeBuilder<PasskeyChallenge> builder) {
        builder.ToTable("PasskeyChallenges");
        builder.HasKey(challenge => challenge.Id);
        builder.Property(challenge => challenge.Id).ValueGeneratedNever();
        builder.HasIndex(challenge => challenge.ExpiresAtUtc);
    }
}
