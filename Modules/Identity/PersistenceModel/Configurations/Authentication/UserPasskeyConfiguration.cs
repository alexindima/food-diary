using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Identity.PersistenceModel.Configurations.Authentication;

internal sealed class UserPasskeyConfiguration : IEntityTypeConfiguration<UserPasskey> {
    public void Configure(EntityTypeBuilder<UserPasskey> builder) {
        builder.ToTable("UserPasskeys", table => table.HasCheckConstraint(
            "CK_UserPasskeys_Slot", $"\"Slot\" BETWEEN 1 AND {UserPasskey.MaxPerUser}"));
        builder.HasKey(key => key.Id);
        builder.Property(key => key.Id).ValueGeneratedNever();
        builder.Property(key => key.UserId).HasConversion(id => id.Value, value => new UserId(value));
        builder.Property(key => key.CredentialId).HasMaxLength(1364);
        builder.Property(key => key.Name).HasMaxLength(100);
        builder.Property(key => key.SignatureCounter).HasConversion<long>();
        builder.HasIndex(key => key.CredentialId).IsUnique();
        builder.HasIndex(key => new { key.UserId, key.Slot }).IsUnique();
    }
}
