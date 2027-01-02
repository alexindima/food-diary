using FluentValidation;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.LookupFavoriteMeals;

public sealed class LookupFavoriteMealsQueryValidator : AbstractValidator<LookupFavoriteMealsQuery> {
    public LookupFavoriteMealsQueryValidator() {
        RuleFor(x => x.UserId).NotNull().Must(id => id != Guid.Empty);
        RuleFor(x => x.MealIds).NotEmpty().Must(ids => ids is { Count: <= PaginationPolicy.MaxPageSize });
        RuleForEach(x => x.MealIds).NotEmpty();
    }
}
