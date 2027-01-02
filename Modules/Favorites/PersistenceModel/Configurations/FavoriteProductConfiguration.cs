using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Favorites.PersistenceModel.Configurations;

internal sealed class FavoriteProductConfiguration : IEntityTypeConfiguration<FavoriteProduct> {
    public void Configure(EntityTypeBuilder<FavoriteProduct> builder) {
        builder.Property(e => e.Id)
            .HasConversion(
                id => id.Value,
                value => new FavoriteProductId(value))
            .ValueGeneratedNever();

        builder.Property(e => e.UserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.ProductId).HasConversion(
            id => id.Value,
            value => new ProductId(value));

        builder.Property(e => e.Name)
            .HasMaxLength(500);

        builder.Property(e => e.PreferredPortionAmount);
        builder.Property(e => e.PreferredMeasurementRevision);

        builder.Property(e => e.CreatedAtUtc)
            .HasColumnType("timestamp with time zone");

        builder.HasIndex(e => new { e.UserId, e.ProductId })
            .IsUnique();

        builder.HasIndex(e => e.UserId);
    }
}
