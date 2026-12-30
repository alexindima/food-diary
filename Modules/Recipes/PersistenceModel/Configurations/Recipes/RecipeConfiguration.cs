using FoodDiary.Modules.Recipes.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FoodDiary.Modules.Recipes.PersistenceModel.Configurations.Recipes;

internal sealed class RecipeConfiguration : IEntityTypeConfiguration<Recipe> {
    public void Configure(EntityTypeBuilder<Recipe> builder) {
        builder.OwnsMany(e => e.Images, images => {
            images.ToTable("RecipeImages");
            images.WithOwner().HasForeignKey("RecipeId");
            images.Property<RecipeId>("RecipeId").HasConversion(id => id.Value, value => new RecipeId(value));
            images.Property(e => e.ImageAssetId).HasConversion(id => id.Value, value => new ImageAssetId(value));
            images.Property(e => e.ImageUrl).HasMaxLength(Recipe.ImageUrlMaxLength);
            images.HasKey("RecipeId", nameof(RecipeImage.ImageAssetId));
            images.HasIndex(e => e.ImageAssetId);
        });
        builder.Navigation(e => e.Images).UsePropertyAccessMode(PropertyAccessMode.Field);

        builder.Property<uint>("xmin").IsRowVersion();

        builder.Property(e => e.Id).HasConversion(
            id => id.Value,
            value => new RecipeId(value));

        builder.Property(e => e.UserId).HasConversion(
            id => id.Value,
            value => new UserId(value));

        builder.Property(e => e.ImageAssetId).HasConversion(
            id => id.HasValue ? id.Value.Value : (Guid?)null,
            value => value.HasValue ? new ImageAssetId(value.Value) : null);

        builder.Property(e => e.Category).HasConversion(category => category.ToCode(), code => RecipeCategoryCodes.Parse(code))
            .HasMaxLength(Recipe.CategoryMaxLength).IsRequired().HasDefaultValue(RecipeCategory.Other);
        builder.ToTable(table => table.HasCheckConstraint("CK_Recipes_Category", "\"Category\" IN ('other', 'breakfast', 'soups', 'salads', 'main_courses', 'side_dishes', 'appetizers', 'sandwiches', 'pasta', 'baking', 'desserts', 'drinks', 'sauces', 'snacks', 'preserves')"));
        builder.ToTable(table => table.HasCheckConstraint("CK_Recipes_CookedWeightGrams",
            FormattableString.Invariant($"\"CookedWeightGrams\" BETWEEN {Recipe.MinCookedWeightGrams} AND {Recipe.MaxCookedWeightGrams}")));
        builder.Property(e => e.Language).HasMaxLength(2).IsRequired().HasDefaultValue("en");
        builder.HasIndex(e => new { e.Visibility, e.Language, e.CreatedOnUtc });
        builder.Property(e => e.Visibility).HasDefaultValue(Visibility.Public);
        builder.Property(e => e.IsNutritionAutoCalculated).HasDefaultValue(value: true);
        builder.HasIndex(e => new { e.UserId, e.CreatedOnUtc });
        builder.HasIndex(e => new { e.Visibility, e.CreatedOnUtc });
        builder.HasIndex(e => e.Name)
            .HasMethod("gin")
            .HasOperators("gin_trgm_ops");
        builder.HasIndex(e => e.Category)
            .HasMethod("gin")
            .HasOperators("gin_trgm_ops");
        builder.HasIndex(e => e.Description)
            .HasMethod("gin")
            .HasOperators("gin_trgm_ops");

        builder.Metadata.FindNavigation(nameof(Recipe.Steps))!
            .SetPropertyAccessMode(PropertyAccessMode.Field);

        builder.Metadata.FindNavigation(nameof(Recipe.NestedRecipeUsages))!
            .SetPropertyAccessMode(PropertyAccessMode.Field);

    }
}
