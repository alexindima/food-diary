using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Admin.PersistenceModel.Configurations;

internal sealed class AdminMcpQaAccountConfiguration : IEntityTypeConfiguration<AdminMcpQaAccount> {
    public void Configure(EntityTypeBuilder<AdminMcpQaAccount> builder) {
        builder.ToTable("AdminMcpQaAccounts", table => {
            table.HasCheckConstraint("CK_AdminMcpQaAccounts_Slot",
                FormattableString.Invariant($"\"Slot\" BETWEEN 1 AND {AdminMcpQaAccount.MaximumSlots}"));
            table.HasCheckConstraint("CK_AdminMcpQaAccounts_AppliedAccount", "(\"UserId\" IS NULL) = (\"AppliedAtUtc\" IS NULL)");
        });
        builder.HasKey(account => account.Slot);
        builder.Property(account => account.Slot).ValueGeneratedNever();
        builder.Property(account => account.ActorUserId).HasConversion(
            id => id.HasValue ? id.Value.Value : (Guid?)null,
            value => value.HasValue ? new UserId(value.Value) : null);
        builder.Property(account => account.UserId).HasConversion(
            id => id.HasValue ? id.Value.Value : (Guid?)null,
            value => value.HasValue ? new UserId(value.Value) : null);
        builder.Property(account => account.Email).IsRequired().HasMaxLength(96);
        builder.HasIndex(account => account.OperationId).IsUnique();
        builder.HasIndex(account => account.UserId).IsUnique();
    }
}
