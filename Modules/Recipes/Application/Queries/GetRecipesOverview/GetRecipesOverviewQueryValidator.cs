using FoodDiary.Modules.Recipes.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FluentValidation;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;

public sealed class GetRecipesOverviewQueryValidator : AbstractValidator<GetRecipesOverviewQuery> {
    public GetRecipesOverviewQueryValidator() {
        RuleFor(x => x.Search).MaximumLength(Recipe.NameMaxLength).WithErrorCode("Validation.Invalid");
        RuleFor(x => x.Scope).Must(scope => scope is null or "mine" or "favorites" or "recent").WithErrorCode("Validation.Invalid");
        RuleFor(x => x.ExcludedRecipeId).Must((query, id) => id is null || (query.Picker && id != Guid.Empty))
            .WithErrorCode("Validation.Invalid");
        RuleFor(x => x.SortBy).Must(sort => sort is "newest" or "fastest" or "name").WithErrorCode("Validation.Invalid");
        RuleFor(x => x.CaloriesFrom).Must(IsValidEnergy).WithErrorCode("Validation.Invalid");
        RuleFor(x => x.CaloriesTo).Must(IsValidEnergy).WithErrorCode("Validation.Invalid")
            .Must((query, upper) => !upper.HasValue || !query.CaloriesFrom.HasValue || upper >= query.CaloriesFrom)
            .WithErrorCode("Validation.Invalid");
        RuleFor(query => query.Category).Must(code => code is null || RecipeCategoryCodes.IsValid(code)).WithErrorCode("Validation.Invalid");
        RuleFor(x => x.UserId)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user")
            .Must(id => id is not null && id.Value != Guid.Empty)
            .WithErrorCode("Authentication.InvalidToken")
            .WithMessage("Unable to identify user");

        RuleFor(x => x.Page)
            .InclusiveBetween(PaginationPolicy.DefaultPage, PaginationPolicy.MaxPageNumber)
            .WithErrorCode("Validation.Invalid");
        RuleFor(x => x.Limit)
            .InclusiveBetween(1, PaginationPolicy.MaxPageSize)
            .WithErrorCode("Validation.Invalid");
        RuleFor(x => x.RecentLimit)
            .InclusiveBetween(1, 50)
            .WithErrorCode("Validation.Invalid");
        RuleFor(x => x.FavoriteLimit)
            .InclusiveBetween(0, 50)
            .WithErrorCode("Validation.Invalid");
    }

    private static bool IsValidEnergy(double? value) => !value.HasValue || (double.IsFinite(value.Value) && value.Value >= 0);
}
