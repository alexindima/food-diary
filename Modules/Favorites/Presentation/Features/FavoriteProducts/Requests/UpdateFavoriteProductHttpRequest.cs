using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Favorites.Presentation.Features.FavoriteProducts.Requests;

public sealed record UpdateFavoriteProductHttpRequest(
    string? Name,
    double PreferredPortionAmount,
    int? ExpectedMeasurementRevision = null,
    bool PreserveName = false,
    bool ResetPreferredPortion = false) : IValidatableObject {
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext) {
        if (ResetPreferredPortion && PreferredPortionAmount != 0) {
            yield return new ValidationResult("Omit the portion amount when resetting it.", [nameof(PreferredPortionAmount)]);
        }
    }
}
