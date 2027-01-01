using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMealSelection;
using FoodDiary.Modules.Meals.Application.Commands.UndoRepeatedMealDay;
using FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Presentation.Mappings;

public static class MealHttpMappings {
    extension(Guid mealId) {
        public DeleteMealCommand ToDeleteCommand(Guid userId, string expectedRevision) =>
                new(userId, mealId) { ExpectedRevision = expectedRevision };
    }

    extension(CreateMealHttpRequest request) {
        public CreateMealCommand ToCommand(Guid userId) =>
                new(
                    userId,
                    request.Date,
                    request.MealType,
                    request.Comment,
                    request.ImageUrl,
                    request.ImageAssetId,
                    ToItemInputs(request.Items),
                    ToAiSessionInputs(request.AiSessions),
                    request.IsNutritionAutoCalculated,
                    request.ManualCalories,
                    request.ManualProteins,
                    request.ManualFats,
                    request.ManualCarbs,
                    request.ManualFiber,
                    request.ManualAlcohol,
                    request.PreMealSatietyLevel,
                    request.PostMealSatietyLevel);
    }

    extension(UpdateMealHttpRequest request) {
        public UpdateMealCommand ToCommand(Guid userId, Guid mealId, string expectedRevision) =>
                new(
                    userId,
                    mealId,
                    request.Date,
                    request.MealType,
                    request.Comment,
                    request.ImageUrl,
                    request.ImageAssetId,
                    ToItemInputs(request.Items),
                    ToAiSessionInputs(request.AiSessions),
                    request.IsNutritionAutoCalculated,
                    request.ManualCalories,
                    request.ManualProteins,
                    request.ManualFats,
                    request.ManualCarbs,
                    request.ManualFiber,
                    request.ManualAlcohol,
                    request.PreMealSatietyLevel,
                    request.PostMealSatietyLevel) {
                    ExpectedRevision = expectedRevision,
                    MealTypeSpecified = request.MealTypeSpecified,
                    CommentSpecified = request.CommentSpecified,
                    ImageSpecified = request.ImageSpecified,
                    PreMealSatietyLevelSpecified = request.PreMealSatietyLevelSpecified,
                    PostMealSatietyLevelSpecified = request.PostMealSatietyLevelSpecified,
                    IsNutritionAutoCalculatedSpecified = request.IsNutritionAutoCalculatedSpecified,
                    ItemsSpecified = request.Items is not null,
                    AiSessionsSpecified = request.AiSessions is not null,
                };
    }

    private static MealItemInput ToInput(MealItemHttpRequest request) =>
        new(request.ProductId, request.RecipeId, request.Amount, request.SourceAiItemId, request.Origin) {
            ExpectedRecipeRevision = request.ExpectedRecipeRevision,
            ExpectedProductRevision = request.ExpectedProductRevision,
            ExpectedProductUnit = request.ExpectedProductUnit,
        };

    private static MealAiSessionInput ToInput(MealAiSessionHttpRequest request) =>
        new(
            request.ImageAssetId,
            request.Source,
            request.RecognizedAtUtc,
            request.Notes,
            ToAiItemInputs(request.Items));

    private static MealAiItemInput ToInput(MealAiItemHttpRequest request) =>
        new(
            request.NameEn,
            request.NameLocal,
            request.Amount,
            request.Unit,
            request.Calories,
            request.Proteins,
            request.Fats,
            request.Carbs,
            request.Fiber,
            request.Alcohol,
            request.Confidence,
            request.Resolution);

    private static List<MealItemInput> ToItemInputs(IReadOnlyList<MealItemHttpRequest>? requests) =>
        requests?.Select(request => request is null ? null! : ToInput(request)).ToList() ?? [];

    extension(RepeatMealHttpRequest request) {
        public RepeatMealCommand ToRepeatCommand(Guid userId, Guid mealId) =>
                new(userId, mealId, request.TargetDate, request.MealType, request.Servings, request.ExpectedRevision);
    }

    extension(RepeatMealSelectionHttpRequest request) {
        public RepeatMealSelectionCommand ToCommand(Guid userId, Guid mealId) =>
            new(userId, mealId, request.TargetDate, request.MealType, request.ExpectedRevision, request.Servings,
                request.Items?.Select(item => item is null ? null! : new RepeatMealSelectionItem(item.Id, item.Amount)).ToArray(),
                request.AllowDuplicate, request.TimeZoneId);
    }

    extension(RepeatMealDayHttpRequest request) {
        public RepeatMealDayCommand ToCommand(Guid userId) =>
            new(userId, request.SourceDate, request.TargetDate, request.TimeZoneId,
                [.. request.Items.Select(item => item is null ? null! :
                    new RepeatMealDayItem(item.MealId, item.ExpectedRevision, item.Servings, item.AllowDuplicate))],
                [.. request.TargetMeals.Select(meal => meal is null ? null! :
                    new RepeatMealDayVersion(meal.MealId, meal.ExpectedRevision))]);
    }

    extension(RepeatedMealDayModel response) {
        public RepeatedMealDayHttpResponse ToHttpResponse() =>
            new(response.UndoToken, response.UndoUntilUtc, response.Count);
    }

    extension(UndoRepeatedMealDayHttpRequest request) {
        public UndoRepeatedMealDayCommand ToCommand(Guid userId) => new(userId, request.UndoToken);
    }

    private static List<MealAiSessionInput> ToAiSessionInputs(IReadOnlyList<MealAiSessionHttpRequest>? requests) =>
        requests?.Select(request => request is null ? null! : ToInput(request)).ToList() ?? [];

    private static List<MealAiItemInput> ToAiItemInputs(IReadOnlyList<MealAiItemHttpRequest>? requests) =>
        requests?.Select(request => request is null ? null! : ToInput(request)).ToList() ?? [];
}
