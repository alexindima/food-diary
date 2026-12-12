using FluentValidation.TestHelper;
using FoodDiary.Nutrition.Contracts.Nutrition.Common;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Common;

namespace FoodDiary.Modules.Meals.Application.Tests;

[ExcludeFromCodeCoverage]
public class CreateMealCommandValidatorTests {
    private readonly CreateMealCommandValidator _validator = new();

    [Theory]
    [InlineData(2048, true)]
    [InlineData(2049, false)]
    public async Task Validate_CommentUsesNormalizedDomainLimit(int length, bool valid) {
        CreateMealCommand command = CreateCommand() with { Comment = $"  {new string('x', length)}  " };

        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);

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
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(CreateCommand() with { Comment = comment });

        result.ShouldNotHaveValidationErrorFor(c => c.Comment);
    }

    [Fact]
    public async Task Validate_WhenUserIdIsNull_HasError() {
        CreateMealCommand command = CreateCommand(useNullUserId: true);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task Validate_WhenUserIdIsEmpty_HasError() {
        CreateMealCommand command = CreateCommand(userId: Guid.Empty);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task Validate_WhenMealTypeInvalid_HasError() {
        CreateMealCommand command = CreateCommand(mealType: "InvalidType");
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.MealType);
    }

    [Fact]
    public async Task Validate_WhenMealTypeIsNull_NoError() {
        CreateMealCommand command = CreateCommand(mealType: null);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldNotHaveValidationErrorFor(c => c.MealType);
    }

    [Fact]
    public async Task Validate_WhenMealTypeIsValid_NoError() {
        CreateMealCommand command = CreateCommand(mealType: "Lunch");
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldNotHaveValidationErrorFor(c => c.MealType);
    }

    [Fact]
    public async Task Validate_WhenNoItemsAndNoAiSessions_HasError() {
        CreateMealCommand command = CreateCommand(items: [], aiSessions: []);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(string.Empty).WithErrorCode("Validation.Required").Only();
    }

    [Fact]
    public async Task Validate_WhenMealItemsContainNull_HasErrorWithoutThrowing() {
        CreateMealCommand command = CreateCommand(items: [null!]);

        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor("Items[0]");
    }

    [Fact]
    public async Task Validate_WhenAiSessionsContainNull_HasErrorWithoutThrowing() {
        CreateMealCommand command = CreateCommand(items: [], aiSessions: [null!]);

        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor("AiSessions[0]");
    }

    [Fact]
    public async Task Validate_WhenAiSessionItemsContainNull_HasErrorWithoutThrowing() {
        CreateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(
                ImageAssetId: null,
                Source: "Text",
                RecognizedAtUtc: DateTime.UtcNow,
                Notes: null,
                Items: [null!])]);

        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor("AiSessions[0].Items[0]");
    }

    [Fact]
    public async Task Validate_WhenPreMealSatietyOutOfRange_HasError() {
        CreateMealCommand command = CreateCommand(preMealSatiety: -1);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.PreMealSatietyLevel);
    }

    [Fact]
    public async Task Validate_WhenPostMealSatietyOutOfRange_HasError() {
        CreateMealCommand command = CreateCommand(postMealSatiety: 10);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.PostMealSatietyLevel);
    }

    [Fact]
    public async Task Validate_WhenItemHasNeitherProductNorRecipe_HasError() {
        CreateMealCommand command = CreateCommand(items: [new MealItemInput(ProductId: null, RecipeId: null, 100)]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("Items[0]")
            .WithErrorCode("Validation.Invalid")
            .WithErrorMessage("Each item must contain productId or recipeId.").Only();
    }

    [Fact]
    public async Task Validate_WhenItemHasBothProductAndRecipe_HasError() {
        CreateMealCommand command = CreateCommand(items: [new MealItemInput(Guid.NewGuid(), Guid.NewGuid(), 100)]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("Items[0]")
            .WithErrorCode("Validation.Invalid")
            .WithErrorMessage("Item cannot contain both productId and recipeId.").Only();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1_000_001)]
    public async Task Validate_WhenItemAmountIsOutOfRange_HasError(double amount) {
        CreateMealCommand command = CreateCommand(items: [new MealItemInput(Guid.NewGuid(), RecipeId: null, amount)]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("Items[0].Amount").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenItemAmountEqualsMaximum_IsValid() {
        CreateMealCommand command = CreateCommand(items: [new MealItemInput(Guid.NewGuid(), RecipeId: null, 1_000_000)]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task Validate_WhenAiItemNameIsBlank_HasError() {
        CreateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(ImageAssetId: null, "Text", DateTime.UtcNow, Notes: null, [
                new MealAiItemInput("", NameLocal: null, 100, "g", 100, 10, 5, 20, 3, 0),
            ])]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("AiSessions[0].Items[0].NameEn").WithErrorCode("Validation.Required").Only();
    }

    [Fact]
    public async Task Validate_WhenAiItemNutritionIsNegative_HasError() {
        CreateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(ImageAssetId: null, "Text", DateTime.UtcNow, Notes: null, [
                new MealAiItemInput("Apple", NameLocal: null, 100, "g", -1, 10, 5, 20, 3, 0),
            ])]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("AiSessions[0].Items[0].Calories").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenAiItemConfidenceIsOutOfRange_HasError() {
        CreateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(ImageAssetId: null, "Text", DateTime.UtcNow, Notes: null, [
                new MealAiItemInput("Apple", NameLocal: null, 100, "g", 100, 10, 5, 20, 3, 0, Confidence: 1.1),
            ])]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("AiSessions[0].Items[0].Confidence").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenAiItemResolutionIsUnknown_HasError() {
        CreateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(ImageAssetId: null, "Text", DateTime.UtcNow, Notes: null, [
                new MealAiItemInput("Apple", NameLocal: null, 100, "g", 100, 10, 5, 20, 3, 0, Resolution: "UnknownResolution"),
            ])]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("AiSessions[0].Items[0].Resolution").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenAiSessionRecognizedAtIsUnspecified_HasError() {
        CreateMealCommand command = CreateCommand(
            items: [],
            aiSessions: [new MealAiSessionInput(ImageAssetId: null, "Text", new DateTime(2026, 3, 26, 12, 0, 0), Notes: null, [
                new MealAiItemInput("Apple", NameLocal: null, 100, "g", 100, 10, 5, 20, 3, 0),
            ])]);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor("AiSessions[0].RecognizedAtUtc").WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task Validate_WhenManualNutritionMissingCalories_HasError() {
        CreateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: null,
            manualProteins: 10, manualFats: 5, manualCarbs: 20, manualFiber: 3);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.ManualCalories);
    }

    [Fact]
    public async Task Validate_WhenManualNutritionNegativeValue_HasError() {
        CreateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: -10,
            manualProteins: 10, manualFats: 5, manualCarbs: 20, manualFiber: 3);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(c => c.ManualCalories);
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData(0d, true)]
    [InlineData(ManualNutritionLimits.MaxNutrient, true)]
    [InlineData(-1d, false)]
    [InlineData(ManualNutritionLimits.MaxNutrient + 1, false)]
    public async Task Validate_ManualAlcoholIsOptionalAndBounded(double? alcohol, bool valid) {
        CreateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: 100, manualProteins: 10, manualFats: 5, manualCarbs: 20, manualFiber: 3)
            with { ManualAlcohol = alcohol, };

        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);

        if (valid) {
            result.ShouldNotHaveAnyValidationErrors();
        } else {
            result.ShouldHaveValidationErrorFor(c => c.ManualAlcohol).WithErrorCode("Validation.Invalid");
        }
    }

    [Fact]
    public async Task Validate_WhenManualNutritionExceedsMaximum_HasError() {
        CreateMealCommand command = CreateCommand(
            isAutoCalculated: false,
            manualCalories: ManualNutritionLimits.MaxCalories + 1,
            manualProteins: ManualNutritionLimits.MaxNutrient + 1,
            manualFats: 5,
            manualCarbs: 20,
            manualFiber: 3);

        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor(c => c.ManualCalories);
        result.ShouldHaveValidationErrorFor(c => c.ManualProteins);
    }

    [Fact]
    public async Task Validate_WhenAutoCalculated_ManualFieldsNotRequired() {
        CreateMealCommand command = CreateCommand(isAutoCalculated: true,
            manualCalories: null, manualProteins: null, manualFats: null,
            manualCarbs: null, manualFiber: null);
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldNotHaveValidationErrorFor(c => c.ManualCalories);
    }

    [Fact]
    public async Task Validate_WhenValidCommand_NoErrors() {
        CreateMealCommand command = CreateCommand();
        TestValidationResult<CreateMealCommand> result = await _validator.TestValidateAsync(command);
        result.ShouldNotHaveAnyValidationErrors();
    }

    private static readonly Guid DefaultUserId = Guid.NewGuid();

    private static CreateMealCommand CreateCommand(
        Guid? userId = null,
        bool useNullUserId = false,
        string? mealType = "Lunch",
        IReadOnlyList<MealItemInput>? items = null,
        IReadOnlyList<MealAiSessionInput>? aiSessions = null,
        bool isAutoCalculated = true,
        double? manualCalories = null,
        double? manualProteins = null,
        double? manualFats = null,
        double? manualCarbs = null,
        double? manualFiber = null,
        int preMealSatiety = 3,
        int postMealSatiety = 4) {
        return new CreateMealCommand(
            useNullUserId ? null : (userId ?? DefaultUserId),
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
            PreMealSatietyLevel: preMealSatiety,
            PostMealSatietyLevel: postMealSatiety);
    }
}
