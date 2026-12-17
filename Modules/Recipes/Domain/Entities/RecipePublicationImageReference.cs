using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Domain.Entities;

public sealed class RecipePublicationImageReference {
    public required Guid RevisionId { get; init; }
    public required ImageAssetId AssetId { get; init; }
    // Preserve the historical identifier after a revision stops protecting the live image.
    public required ImageAssetId? ActiveAssetId { get; init; }
}
