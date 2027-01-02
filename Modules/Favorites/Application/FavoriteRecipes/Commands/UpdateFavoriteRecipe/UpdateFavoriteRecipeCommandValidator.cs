using FluentValidation;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.UpdateFavoriteRecipe;

public sealed class UpdateFavoriteRecipeCommandValidator : AbstractValidator<UpdateFavoriteRecipeCommand> {
    public UpdateFavoriteRecipeCommandValidator() {
        RuleFor(x => x.FavoriteRecipeId).NotEmpty().WithErrorCode("Validation.Required");
        RuleFor(x => x.PreferredServings).Must(FavoriteRecipePortion.IsValid).WithErrorCode("Validation.Invalid");
        RuleFor(x => x.ExpectedServingRevision).NotEmpty().MaximumLength(64);
    }
}
