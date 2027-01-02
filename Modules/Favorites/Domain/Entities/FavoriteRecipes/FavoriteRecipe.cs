using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;

public sealed class FavoriteRecipe : Entity<FavoriteRecipeId> {
    private const int NameMaxLength = 2048;
    public UserId UserId { get; private set; }
    public RecipeId RecipeId { get; private set; }
    public string? Name { get; private set; }
    public double? PreferredServings { get; private set; }
    public string? PreferredServingRevision { get; private set; }
    public DateTime CreatedAtUtc { get; private set; }

    private FavoriteRecipe() {
    }

    public static FavoriteRecipe Create(UserId userId, RecipeId recipeId, string? name = null) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId cannot be empty.", nameof(userId));
        }

        if (recipeId == RecipeId.Empty) {
            throw new ArgumentException("RecipeId cannot be empty.", nameof(recipeId));
        }

        var favorite = new FavoriteRecipe {
            Id = FavoriteRecipeId.New(),
            UserId = userId,
            RecipeId = recipeId,
            Name = NormalizeOptionalText(name),
            CreatedAtUtc = DomainTime.UtcNow,
        };

        favorite.SetCreated();
        return favorite;
    }

    public void UpdateName(string? name) {
        string? normalized = NormalizeOptionalText(name);
        if (string.Equals(Name, normalized, StringComparison.Ordinal)) {
            return;
        }

        Name = normalized;
        SetModified();
    }

    public void UpdatePreferredServings(RecipeServingQuantity? servings, string? servingRevision) {
        if (servings is not null) {
            ArgumentException.ThrowIfNullOrWhiteSpace(servingRevision);
        }

        string? revision = servings is null ? null : servingRevision;
        if (PreferredServings == servings?.Value && string.Equals(PreferredServingRevision, revision, StringComparison.Ordinal)) {
            return;
        }

        PreferredServings = servings?.Value;
        PreferredServingRevision = revision;
        SetModified();
    }

    private static string? NormalizeOptionalText(string? value) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string trimmed = value.Trim();
        return trimmed.Length > NameMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), "Name exceeds the maximum length.")
            : trimmed;
    }
}
