using FluentValidation.TestHelper;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecentRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Tests;

[ExcludeFromCodeCoverage]
public class RecipesAdditionalValidatorTests {
    // â”€â”€ DuplicateRecipe â”€â”€

    [Fact]
    public async Task DuplicateRecipe_WithNullUserId_HasError() {
        TestValidationResult<DuplicateRecipeCommand> result = await new DuplicateRecipeCommandValidator().TestValidateAsync(
            new DuplicateRecipeCommand(UserId: null, Guid.NewGuid()));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task DuplicateRecipe_WithEmptyRecipeId_HasError() {
        TestValidationResult<DuplicateRecipeCommand> result = await new DuplicateRecipeCommandValidator().TestValidateAsync(
            new DuplicateRecipeCommand(Guid.NewGuid(), Guid.Empty));
        result.ShouldHaveValidationErrorFor(c => c.RecipeId);
    }

    // â”€â”€ GetRecipeById â”€â”€

    [Fact]
    public async Task GetRecipeById_WithNullUserId_HasError() {
        TestValidationResult<GetRecipeByIdQuery> result = await new GetRecipeByIdQueryValidator().TestValidateAsync(
            new GetRecipeByIdQuery(UserId: null, Guid.NewGuid(), IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task GetRecipeById_WithEmptyRecipeId_HasError() {
        TestValidationResult<GetRecipeByIdQuery> result = await new GetRecipeByIdQueryValidator().TestValidateAsync(
            new GetRecipeByIdQuery(Guid.NewGuid(), Guid.Empty, IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.RecipeId);
    }

    // â”€â”€ GetRecipes â”€â”€

    [Fact]
    public async Task GetRecipes_WithZeroPage_HasError() {
        TestValidationResult<GetRecipesQuery> result = await new GetRecipesQueryValidator().TestValidateAsync(
            new GetRecipesQuery(Guid.NewGuid(), 0, 10, Search: null, IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.Page);
    }

    [Fact]
    public async Task GetRecipes_WithZeroLimit_HasError() {
        TestValidationResult<GetRecipesQuery> result = await new GetRecipesQueryValidator().TestValidateAsync(
            new GetRecipesQuery(Guid.NewGuid(), 1, 0, Search: null, IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.Limit);
    }

    [Fact]
    public async Task GetRecipes_WithPagingAboveSupportedBounds_HasErrors() {
        TestValidationResult<GetRecipesQuery> result = await new GetRecipesQueryValidator().TestValidateAsync(
            new GetRecipesQuery(Guid.NewGuid(), 10_001, 101, Search: null, IncludePublic: false));

        Assert.Multiple(
            () => result.ShouldHaveValidationErrorFor(c => c.Page),
            () => result.ShouldHaveValidationErrorFor(c => c.Limit));
    }

    // â”€â”€ GetRecentRecipes â”€â”€

    [Fact]
    public async Task GetRecentRecipes_WithNullUserId_HasError() {
        TestValidationResult<GetRecentRecipesQuery> result = await new GetRecentRecipesQueryValidator().TestValidateAsync(
            new GetRecentRecipesQuery(UserId: null, 10, IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task GetRecentRecipes_WithLimitAboveSupportedBound_HasError() {
        TestValidationResult<GetRecentRecipesQuery> result = await new GetRecentRecipesQueryValidator().TestValidateAsync(
            new GetRecentRecipesQuery(Guid.NewGuid(), 51, IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.Limit);
    }

    // â”€â”€ GetRecipesWithRecent â”€â”€

    [Fact]
    public async Task GetRecipesOverview_AllowsACompleteRecipeNameOnlyUpToTheDomainLimitAsync() {
        var validator = new GetRecipesOverviewQueryValidator();
        var query = new GetRecipesOverviewQuery(Guid.NewGuid(), 1, 10, new string('a', Recipe.NameMaxLength), IncludePublic: false);
        (await validator.TestValidateAsync(query)).ShouldNotHaveValidationErrorFor(q => q.Search);
        (await validator.TestValidateAsync(query with { Search = query.Search + "b" })).ShouldHaveValidationErrorFor(q => q.Search);
    }

    [Fact]
    public async Task GetRecipesOverview_OnlyPickerMayExcludeANonemptyRecipeId() {
        var validator = new GetRecipesOverviewQueryValidator();
        var query = new GetRecipesOverviewQuery(Guid.NewGuid(), 1, 10, Search: null, IncludePublic: true,
            Picker: true, ExcludedRecipeId: Guid.NewGuid());
        (await validator.TestValidateAsync(query)).ShouldNotHaveAnyValidationErrors();
        (await validator.TestValidateAsync(query with { Picker = false })).ShouldHaveValidationErrorFor(x => x.ExcludedRecipeId);
        (await validator.TestValidateAsync(query with { ExcludedRecipeId = Guid.Empty })).ShouldHaveValidationErrorFor(x => x.ExcludedRecipeId);
    }

    [Fact]
    public async Task GetRecipesOverview_RejectsUnknownScopeSortAndInvertedServingRange() {
        TestValidationResult<GetRecipesOverviewQuery> result = await new GetRecipesOverviewQueryValidator().TestValidateAsync(
            new GetRecipesOverviewQuery(Guid.NewGuid(), 1, 10, Search: null, IncludePublic: false,
                CaloriesFrom: 401, CaloriesTo: 400, Scope: "shared", SortBy: "unknown"));
        Assert.Multiple(
            () => result.ShouldHaveValidationErrorFor(c => c.Scope),
            () => result.ShouldHaveValidationErrorFor(c => c.SortBy),
            () => result.ShouldHaveValidationErrorFor(c => c.CaloriesTo));
    }

    [Fact]
    public async Task GetRecipesOverview_WithNullUserId_HasError() {
        TestValidationResult<GetRecipesOverviewQuery> result = await new GetRecipesOverviewQueryValidator().TestValidateAsync(
            new GetRecipesOverviewQuery(UserId: null, 1, 10, Search: null, IncludePublic: false));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task GetRecipesOverview_WithPagingAboveSupportedBounds_HasErrors() {
        TestValidationResult<GetRecipesOverviewQuery> result = await new GetRecipesOverviewQueryValidator().TestValidateAsync(
            new GetRecipesOverviewQuery(
                Guid.NewGuid(),
                10_001,
                101,
                Search: null,
                IncludePublic: false,
                RecentLimit: 51,
                FavoriteLimit: 51));

        Assert.Multiple(
            () => result.ShouldHaveValidationErrorFor(c => c.Page),
            () => result.ShouldHaveValidationErrorFor(c => c.Limit),
            () => result.ShouldHaveValidationErrorFor(c => c.RecentLimit),
            () => result.ShouldHaveValidationErrorFor(c => c.FavoriteLimit));
    }
}
