using FluentValidation.TestHelper;
using FoodDiary.Modules.Recipes.Application.Queries.ExploreRecipes;

namespace FoodDiary.Modules.Recipes.Application.Tests;

[ExcludeFromCodeCoverage]
public class ExploreRecipesQueryValidatorTests {
    private readonly ExploreRecipesQueryValidator _validator = new();

    [Theory]
    [InlineData(0)]
    [InlineData(10_001)]
    public async Task Validate_WithOutOfRangePage_HasError(int page) {
        var query = new ExploreRecipesQuery(Guid.NewGuid(), page, 10, Search: null, Category: null, MaxPrepTime: null, "newest");
        TestValidationResult<ExploreRecipesQuery> result = await _validator.TestValidateAsync(query);
        result.ShouldHaveValidationErrorFor(q => q.Page).WithErrorCode("Validation.Invalid").Only();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(51)]
    public async Task Validate_WithOutOfRangeLimit_HasError(int limit) {
        var query = new ExploreRecipesQuery(Guid.NewGuid(), 1, limit, Search: null, Category: null, MaxPrepTime: null, "newest");
        TestValidationResult<ExploreRecipesQuery> result = await _validator.TestValidateAsync(query);
        result.ShouldHaveValidationErrorFor(q => q.Limit).WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WithInvalidSortBy_HasError() {
        var query = new ExploreRecipesQuery(Guid.NewGuid(), 1, 10, Search: null, Category: null, MaxPrepTime: null, "invalid");
        TestValidationResult<ExploreRecipesQuery> result = await _validator.TestValidateAsync(query);
        result.ShouldHaveValidationErrorFor(q => q.SortBy);
    }

    [Theory]
    [InlineData("newest")]
    [InlineData("popular")]
    public async Task Validate_WithValidSortBy_NoErrors(string sortBy) {
        var query = new ExploreRecipesQuery(Guid.NewGuid(), 1, 10, Search: null, Category: null, MaxPrepTime: null, sortBy);
        TestValidationResult<ExploreRecipesQuery> result = await _validator.TestValidateAsync(query);
        result.ShouldNotHaveAnyValidationErrors();
    }
}
