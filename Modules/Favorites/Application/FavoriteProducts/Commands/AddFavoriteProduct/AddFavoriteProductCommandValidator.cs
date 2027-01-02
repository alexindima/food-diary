using FluentValidation;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.AddFavoriteProduct;

public sealed class AddFavoriteProductCommandValidator : AbstractValidator<AddFavoriteProductCommand> {
    public AddFavoriteProductCommandValidator() {
        RuleFor(x => x.ProductId)
            .NotEmpty()
            .WithErrorCode("Validation.Required")
            .WithMessage("Product id must not be empty.");

        RuleFor(x => x.ExpectedMeasurementRevision)
            .GreaterThanOrEqualTo(0)
            .WithErrorCode("Validation.Invalid");

        RuleFor(x => x.PreferredPortionAmount)
            .GreaterThan(0)
            .LessThanOrEqualTo(ProductUnitQuantity.MaxValue)
            .Must(value => !double.IsNaN(value!.Value) && !double.IsInfinity(value.Value))
            .When(x => x.PreferredPortionAmount.HasValue)
            .WithErrorCode("Validation.Invalid")
            .WithMessage("Preferred portion amount must be a positive finite number.");
    }
}
