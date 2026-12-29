using FoodDiary.Modules.Recipes.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FluentValidation;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipes;

public sealed class GetPublicRecipesQueryValidator : AbstractValidator<GetPublicRecipesQuery> {
    public GetPublicRecipesQueryValidator() {
        RuleFor(query => query.Language).Must(value => value is null or "en" or "ru").WithErrorCode("Validation.Invalid");
        RuleFor(query => query.SortBy).NotNull().Must(value => value is "newest" or "oldest" or "fastest" or "slowest" or "name" or "name_desc").WithErrorCode("Validation.Invalid");
        RuleFor(query => query.Page).InclusiveBetween(1, PaginationPolicy.MaxPageNumber).WithErrorCode("Validation.Invalid");
        RuleFor(query => query.Limit).InclusiveBetween(1, 50).WithErrorCode("Validation.Invalid");
        RuleFor(query => query.MaxTotalTime).GreaterThan(0).WithErrorCode("Validation.Invalid").When(query => query.MaxTotalTime.HasValue);
        RuleFor(query => query.Search).MaximumLength(128).WithErrorCode("Validation.Invalid");
        RuleFor(query => query.Category).Must(code => code is null || RecipeCategoryCodes.IsValid(code)).WithErrorCode("Validation.Invalid");
        RuleFor(query => query.Serving).Must(IsValidServing).WithErrorCode("Validation.Invalid");
    }

    private static bool IsValidServing(RecipeServingFilters? serving) =>
        serving is null || (IsValidNumber(serving.MaxCaloriesPerServing) && IsValidNumber(serving.MinProteinPerServing)
            && IsValidNumber(serving.RemainingCalories) && IsValidNumber(serving.RemainingProtein)
            && IsValidNumber(serving.RemainingFat) && IsValidNumber(serving.RemainingCarbs)
            && (serving.SmartPortions
                ? serving.RemainingCalories.HasValue && serving.SnackCalories.HasValue && IsValidNumber(serving.SnackCalories)
                : !serving.Snack && !serving.SnackCalories.HasValue)
            && (serving.RemainingCalories is not null ||
                serving is { RemainingProtein: null, RemainingFat: null, RemainingCarbs: null }));

    private static bool IsValidNumber(double? value) => !value.HasValue || (double.IsFinite(value.Value) && value.Value >= 0);
}
