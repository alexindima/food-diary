using FluentValidation;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.AddFavoriteRecipe;

public sealed class AddFavoriteRecipeCommandValidator : AbstractValidator<AddFavoriteRecipeCommand> {
    public AddFavoriteRecipeCommandValidator() {
        RuleFor(x => x.RecipeId)
            .NotEmpty()
            .WithErrorCode("Validation.Required")
            .WithMessage("Recipe id must not be empty.");
        RuleFor(x => x.Name).MaximumLength(500);
        RuleFor(x => x.PreferredServings).Must(FavoriteRecipePortion.IsValid).WithErrorCode("Validation.Invalid");
        RuleFor(x => x.ExpectedServingRevision).NotEmpty().When(x => x.PreferredServings.HasValue);
        RuleFor(x => x.ExpectedServingRevision).MaximumLength(64);
    }
}
