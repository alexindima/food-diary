using FluentValidation;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.LookupFavoriteRecipes;

public sealed class LookupFavoriteRecipesQueryValidator : AbstractValidator<LookupFavoriteRecipesQuery> {
    public LookupFavoriteRecipesQueryValidator() {
        RuleFor(x => x.RecipeIds).Must(ids => ids is { Count: > 0 and <= PaginationPolicy.MaxPageSize }
            && !ids.Contains(Guid.Empty)).WithErrorCode("Validation.Invalid");
    }
}
