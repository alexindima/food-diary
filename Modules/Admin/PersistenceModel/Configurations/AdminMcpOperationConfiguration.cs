using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Admin.PersistenceModel.Configurations;

internal sealed class AdminMcpOperationConfiguration : IEntityTypeConfiguration<AdminMcpOperation> {
    public void Configure(EntityTypeBuilder<AdminMcpOperation> builder) {
        builder.ToTable("AdminMcpOperations");
        builder.HasKey(operation => operation.Id);
        builder.Property(operation => operation.ActorUserId).HasConversion(id => id.Value, value => new UserId(value));
        builder.Property(operation => operation.TargetUserId).HasConversion(id => id.Value, value => new UserId(value));
        builder.Property(operation => operation.Reason).IsRequired().HasMaxLength(AdminMcpOperation.MaximumReasonLength);
        builder.HasIndex(operation => operation.ActorUserId);
        builder.HasIndex(operation => operation.TargetUserId);
        builder.HasIndex(operation => new { operation.ExpiresAtUtc, operation.Id }).HasFilter("\"AppliedAtUtc\" IS NULL");
    }
}
