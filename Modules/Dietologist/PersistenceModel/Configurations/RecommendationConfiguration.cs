using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Dietologist.PersistenceModel.Configurations;

internal sealed class RecommendationConfiguration : IEntityTypeConfiguration<Recommendation> {
    public void Configure(EntityTypeBuilder<Recommendation> builder) {
        builder.Property<uint>("xmin").IsRowVersion();

        builder.Property(e => e.Id)
            .HasConversion(
                id => id.Value,
                value => new RecommendationId(value))
            .ValueGeneratedNever();

        builder.Property(e => e.DietologistUserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.ClientUserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.InvitationId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new DietologistInvitationId(value.Value) : null);
        builder.HasOne<DietologistInvitation>().WithMany()
            .HasForeignKey(e => e.InvitationId).OnDelete(DeleteBehavior.SetNull);
        builder.Property(e => e.LastReadReplyId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new RecommendationCommentId(value.Value) : null);
        builder.Property(e => e.LastReadClientReplyId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new RecommendationCommentId(value.Value) : null);
        builder.Property(e => e.LinkedMealId)
            .HasConversion(id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new MealId(value.Value) : null);

        builder.Property(e => e.Text)
            .IsRequired()
            .HasMaxLength(2000);

        builder.HasIndex(e => e.ClientUserId);
        builder.HasIndex(e => new { e.DietologistUserId, e.ClientUserId });
    }
}
