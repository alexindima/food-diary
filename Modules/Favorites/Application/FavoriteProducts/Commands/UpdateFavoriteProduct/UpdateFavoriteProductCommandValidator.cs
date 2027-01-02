using FluentValidation;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.UpdateFavoriteProduct;

public sealed class UpdateFavoriteProductCommandValidator : AbstractValidator<UpdateFavoriteProductCommand> {
    public UpdateFavoriteProductCommandValidator() {
        RuleFor(x => x.FavoriteProductId)
            .NotEmpty()
            .WithErrorCode("Validation.Required")
            .WithMessage("Favorite product id must not be empty.");

        RuleFor(x => x.ExpectedMeasurementRevision)
            .GreaterThanOrEqualTo(0)
            .WithErrorCode("Validation.Invalid");

        RuleFor(x => x.PreferredPortionAmount)
            .GreaterThan(0)
            .LessThanOrEqualTo(ProductUnitQuantity.MaxValue)
            .Must(value => value is null || double.IsFinite(value.Value))
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Preferred portion amount must be a positive finite number.");
    }
}
