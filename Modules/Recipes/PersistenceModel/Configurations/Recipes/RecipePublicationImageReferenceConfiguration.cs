using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Recipes.PersistenceModel.Configurations.Recipes;

internal sealed class RecipePublicationImageReferenceConfiguration : IEntityTypeConfiguration<RecipePublicationImageReference> {
    public void Configure(EntityTypeBuilder<RecipePublicationImageReference> builder) {
        builder.ToTable("RecipePublicationImageReferences", table =>
            table.HasCheckConstraint("CK_RecipePublicationImages_ActiveAsset", "\"ActiveAssetId\" IS NULL OR \"ActiveAssetId\" = \"AssetId\""));
        builder.HasKey(image => new { image.RevisionId, image.AssetId });
        builder.HasIndex(image => image.AssetId);
        builder.HasIndex(image => image.ActiveAssetId);
        builder.Property(image => image.AssetId).HasConversion(id => id.Value, value => (ImageAssetId)value);
        builder.Property(image => image.ActiveAssetId).HasConversion(
            id => id.HasValue ? id.Value.Value : (Guid?)null,
            value => value.HasValue ? new ImageAssetId(value.Value) : null);
    }
}
