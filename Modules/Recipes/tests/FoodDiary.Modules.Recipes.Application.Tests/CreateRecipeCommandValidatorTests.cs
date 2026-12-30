using FoodDiary.Modules.Recipes.Domain.ValueObjects;
using FoodDiary.Domain.Primitives;
using FluentValidation.Results;
using FoodDiary.Nutrition.Contracts.Nutrition.Common;
using FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Tests;

[ExcludeFromCodeCoverage]
public class CreateRecipeCommandValidatorTests {
    [Theory]
    [InlineData(null, true)]
    [InlineData(0.1, true)]
    [InlineData(420.5, true)]
    [InlineData(1_000_000d, true)]
    [InlineData(0d, false)]
    [InlineData(-5d, false)]
    [InlineData(1_000_000.1, false)]
    [InlineData(double.NaN, false)]
    [InlineData(double.PositiveInfinity, false)]
    public async Task ValidateAsync_ValidatesOptionalCookedWeight(double? weight, bool valid) {
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [CreateStep(1, "Mix")]) with {
            CookedWeightGrams = weight,
        };

        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(command);

        Assert.Equal(valid, result.IsValid);
    }

    [Theory]
    [InlineData(null, false)]
    [InlineData(0d, true)]
    public async Task ValidateAsync_ManualCaloriesDistinguishesMissingFromExplicitZero(double? calories, bool valid) {
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [CreateStep(1, "Mix")]) with {
            CalculateNutritionAutomatically = false,
            ManualCalories = calories,
            ManualProteins = 20,
            ManualFats = 0,
            ManualCarbs = 0,
            ManualFiber = 0,
        };

        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(command);

        Assert.Equal(valid, result.IsValid);
    }

    [Theory]
    [InlineData("Private", 1, null, true)]
    [InlineData("Public", 1, null, false)]
    [InlineData("Private", 2, null, false)]
    [InlineData("Private", 1, "Mix", false)]
    public async Task ValidateAsync_OnlyPrivateFirstIngredientGroupMayOmitInstructions(
        string visibility, int order, string? title, bool valid) {
        RecipeStepInput group = CreateStep(order, string.Empty) with { Title = title };
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [group]) with { Visibility = visibility };

        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(command);

        Assert.Equal(valid, result.IsValid);
    }

    [Theory]
    [InlineData("Salt", null, true)]
    [InlineData("Tomatoes", "2 pieces", true)]
    [InlineData("", "to taste", false)]
    [InlineData("   ", null, false)]
    public async Task ValidateAsync_TextIngredient_ValidatesNameWithoutNumericAmount(string name, string? amount, bool valid) {
        RecipeStepInput step = CreateStep(1, "Season") with {
            Ingredients = [new RecipeIngredientInput(ProductId: null, NestedRecipeId: null, Amount: 0) { TextName = name, AmountText = amount }],
        };
        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(CreateCommand(Guid.NewGuid(), [step]));
        Assert.Equal(valid, result.IsValid);
    }

    [Fact]
    public async Task ValidateAsync_TextIngredient_RejectsMixedReferencesAndOversizedText() {
        RecipeStepInput step = CreateStep(1, "Season") with {
            Ingredients = [new RecipeIngredientInput(ProductId: Guid.NewGuid(), NestedRecipeId: null, Amount: 100) {
                TextName = new string('a', 257), AmountText = new string('a', 129),
            }],
        };
        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(CreateCommand(Guid.NewGuid(), [step]));
        Assert.False(result.IsValid);
    }

    [Theory]
    [InlineData("Preheat the oven", true)]
    [InlineData("", false)]
    [InlineData("   ", false)]
    public async Task ValidateAsync_WithIngredientFreeStep_RequiresDescription(string description, bool valid) {
        RecipeStepInput step = CreateStep(1, description) with { Ingredients = [] };
        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(CreateCommand(Guid.NewGuid(), [step]));
        Assert.Equal(valid, result.IsValid);
    }

    [Fact]
    public async Task ValidateAsync_WithDuplicateStepOrder_ReturnsValidationError() {
        var validator = new CreateRecipeCommandValidator();
        CreateRecipeCommand command = CreateCommand(
            Guid.NewGuid(),
            [
                CreateStep(order: 1, "Step 1"),
                CreateStep(order: 1, "Step 2 duplicate"),
            ]);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "Steps"
, StringComparison.Ordinal) && string.Equals(e.ErrorCode, "Validation.Invalid"
, StringComparison.Ordinal) && string.Equals(e.ErrorMessage, "Step order values must be unique", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ValidateAsync_WithDistinctEffectiveStepOrder_Passes() {
        var validator = new CreateRecipeCommandValidator();
        CreateRecipeCommand command = CreateCommand(
            Guid.NewGuid(),
            [
                CreateStep(order: 0, "Step uses index fallback to 1"),
                CreateStep(order: 2, "Explicit step 2"),
            ]);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task ValidateAsync_WithNullSteps_ReturnsValidationError() {
        var validator = new CreateRecipeCommandValidator();
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), steps: null);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "Steps", StringComparison.Ordinal)
            && string.Equals(e.ErrorCode, "Validation.Required", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ValidateAsync_WithNullStep_ReturnsValidationErrorWithoutThrowing() {
        var validator = new CreateRecipeCommandValidator();
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [null!]);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Steps[0]", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ValidateAsync_WithNullIngredient_ReturnsValidationErrorWithoutThrowing() {
        RecipeStepInput step = CreateStep(order: 1, "Step") with { Ingredients = [null!] };
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [step]);

        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Steps[0].Ingredients[0]", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ValidateAsync_WithEmptySteps_ReturnsValidationError() {
        var validator = new CreateRecipeCommandValidator();
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), []);

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, "Steps", StringComparison.Ordinal)
            && string.Equals(e.ErrorCode, "Validation.Invalid", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ValidateAsync_WithManualNutritionAboveMaximum_ReturnsValidationError() {
        var validator = new CreateRecipeCommandValidator();
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [CreateStep(order: 1, "Step")]) with {
            CalculateNutritionAutomatically = false,
            ManualCalories = ManualNutritionLimits.MaxCalories + 1,
            ManualProteins = ManualNutritionLimits.MaxNutrient + 1,
            ManualFats = 10,
            ManualCarbs = 20,
            ManualFiber = 3,
            ManualAlcohol = 0,
        };

        ValidationResult result = await validator.ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, nameof(CreateRecipeCommand.ManualCalories), StringComparison.Ordinal));
        Assert.Contains(result.Errors, e => string.Equals(e.PropertyName, nameof(CreateRecipeCommand.ManualProteins), StringComparison.Ordinal));
    }

    [Fact]
    public async Task ValidateAsync_WithValuesBeyondDomainLimits_ReturnsValidationErrors() {
        RecipeStepInput step = CreateStep(
            order: 1,
            description: new string('s', RecipeStepContentState.InstructionMaxLength + 1)) with {
            Title = new string('t', RecipeStepContentState.TitleMaxLength + 1),
            ImageUrl = new string('i', RecipeStepContentState.ImageUrlMaxLength + 1),
            Ingredients = [new RecipeIngredientInput(
                Guid.NewGuid(), NestedRecipeId: null, Amount: RecipeIngredient.MaxAmount + 1)],
        };
        CreateRecipeCommand command = CreateCommand(Guid.NewGuid(), [step]) with {
            Name = new string('n', Recipe.NameMaxLength + 1),
            Description = new string('d', Recipe.DescriptionMaxLength + 1),
            Comment = new string('c', Recipe.CommentMaxLength + 1),
            Category = new string('g', Recipe.CategoryMaxLength + 1),
            ImageUrl = new string('i', Recipe.ImageUrlMaxLength + 1),
        };

        ValidationResult result = await new CreateRecipeCommandValidator().ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, nameof(CreateRecipeCommand.Name), StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, nameof(CreateRecipeCommand.Description), StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Steps[0].Description", StringComparison.Ordinal));
        Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, "Steps[0].Ingredients[0].Amount", StringComparison.Ordinal));
    }

    private static CreateRecipeCommand CreateCommand(Guid userId, IReadOnlyList<RecipeStepInput>? steps) {
        return new CreateRecipeCommand(
            userId,
            Name: "Soup",
            Description: "Desc",
            Comment: "Comment",
            Category: "main_courses",
            ImageUrl: null,
            ImageAssetId: null,
            PrepTime: 10,
            CookTime: 20,
            Servings: 2,
            Visibility: Visibility.Public.ToString(),
            CalculateNutritionAutomatically: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            Steps: steps!);
    }

    private static RecipeStepInput CreateStep(int order, string description) {
        return new RecipeStepInput(
            Order: order,
            Description: description,
            Title: null,
            ImageUrl: null,
            ImageAssetId: null,
            Ingredients: [new RecipeIngredientInput(ProductId: Guid.NewGuid(), NestedRecipeId: null, Amount: 100)]);
    }
}
