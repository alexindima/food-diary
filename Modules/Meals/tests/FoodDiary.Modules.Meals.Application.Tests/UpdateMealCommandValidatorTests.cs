using FluentValidation.TestHelper;
using FoodDiary.Nutrition.Contracts.Nutrition.Common;
using FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;
using FoodDiary.Modules.Meals.Application.Common;

namespace FoodDiary.Modules.Meals.Application.Tests;

[ExcludeFromCodeCoverage]
public class UpdateMealCommandValidatorTests {
    private readonly UpdateMealCommandValidator _validator = new();

    [Theory]
    [InlineData(2048, true)]
    [InlineData(2049, false)]
    public async Task Validate_CommentUsesNormalizedDomainLimit(int length, bool valid) {
        UpdateMealCommand command = CreateCommand() with { Comment = $"  {new string('x', length)}  " };

        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);

        if (valid) {
            result.ShouldNotHaveValidationErrorFor(c => c.Comment);
        } else {
            result.ShouldHaveValidationErrorFor(c => c.Comment).WithErrorCode("Validation.Invalid");
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Validate_CommentMayBeCleared(string? comment) {
        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(CreateCommand() with { Comment = comment });

        result.ShouldNotHaveValidationErrorFor(c => c.Comment);
    }

    [Fact]
    public async Task Validate_WhenMealIdIsEmpty_HasError() {
        UpdateMealCommand command = CreateCommand(mealId: Guid.Empty);
        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.MealId);
    }

    [Fact]
    public async Task Validate_WhenNoItemsAndNoAiSessions_HasError() {
        UpdateMealCommand command = CreateCommand(items: [], aiSessions: []);
        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(string.Empty).WithErrorCode("Validation.Required").Only();
    }

    [Fact]
    public async Task Validate_WhenMealItemsContainNull_HasErrorWithoutThrowing() {
        UpdateMealCommand command = CreateCommand(items: [null!]);

        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor("Items[0]");
    }

    [Fact]
    public async Task Validate_WhenManualItemAmountIsTooLarge_HasError() {
        UpdateMealCommand command = CreateCommand(items: [new MealItemInput(Guid.NewGuid(), RecipeId: null, 1_000_001)]);
        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("Items[0].Amount").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenAiItemAmountIsZero_HasError() {
        UpdateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(ImageAssetId: null, "Text", DateTime.UtcNow, Notes: null, [
                new MealAiItemInput("Apple", NameLocal: null, 0, "g", 100, 10, 5, 20, 3, 0),
            ])]);
        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("AiSessions[0].Items[0].Amount").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenManualNutritionMissingFiber_HasError() {
        UpdateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: 100,
            manualProteins: 10,
            manualFats: 5,
            manualCarbs: 20,
            manualFiber: null);
        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.ManualFiber);
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData(0d, true)]
    [InlineData(ManualNutritionLimits.MaxNutrient, true)]
    [InlineData(-1d, false)]
    [InlineData(ManualNutritionLimits.MaxNutrient + 1, false)]
    public async Task Validate_ManualAlcoholIsOptionalAndBounded(double? alcohol, bool valid) {
        UpdateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: 100, manualProteins: 10, manualFats: 5, manualCarbs: 20, manualFiber: 3)
            with { ManualAlcohol = alcohol, };

        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);

        if (valid) {
            result.ShouldNotHaveAnyValidationErrors();
        } else {
            result.ShouldHaveValidationErrorFor(c => c.ManualAlcohol).WithErrorCode("Validation.Invalid");
        }
    }

    [Fact]
    public async Task Validate_WhenManualNutritionExceedsMaximum_HasError() {
        UpdateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: ManualNutritionLimits.MaxCalories + 1,
            manualProteins: 10,
            manualFats: ManualNutritionLimits.MaxNutrient + 1,
            manualCarbs: 20,
            manualFiber: 3);

        TestValidationResult<UpdateMealCommand> result = await _validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor(c => c.ManualCalories);
        result.ShouldHaveValidationErrorFor(c => c.ManualFats);
    }

    private static UpdateMealCommand CreateCommand(
        Guid? userId = null,
        Guid? mealId = null,
        string? mealType = "Lunch",
        IReadOnlyList<MealItemInput>? items = null,
        IReadOnlyList<MealAiSessionInput>? aiSessions = null,
        bool isAutoCalculated = true,
        double? manualCalories = null,
        double? manualProteins = null,
        double? manualFats = null,
        double? manualCarbs = null,
        double? manualFiber = null) {
        return new UpdateMealCommand(
            userId ?? Guid.NewGuid(),
            mealId ?? Guid.NewGuid(),
            DateTime.UtcNow,
            mealType,
            Comment: null,
            ImageUrl: null,
            ImageAssetId: null,
            Items: items ?? [new MealItemInput(Guid.NewGuid(), RecipeId: null, 100)],
            AiSessions: aiSessions ?? [],
            IsNutritionAutoCalculated: isAutoCalculated,
            ManualCalories: manualCalories,
            ManualProteins: manualProteins,
            ManualFats: manualFats,
            ManualCarbs: manualCarbs,
            ManualFiber: manualFiber,
            ManualAlcohol: null,
            PreMealSatietyLevel: 3,
            PostMealSatietyLevel: 4);
    }
}
