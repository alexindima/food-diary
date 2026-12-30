using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.FinishMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetActiveMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.CreatePersonalMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.DeleteMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlanById;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewPersonalMealPlan;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;

public static class MealPlanHttpMappings {
    public static AddMealPlanRecipeCommand ToAddRecipeCommand(this AddMealPlanRecipeHttpRequest request, Guid userId, Guid planId) =>
        new(userId, planId, request.RecipeId, request.ExpectedRecipeRevision, request.MealType,
            [.. request.Days.Select(day => day is null
                ? new MealPlanRecipeDayInput(0, 0, Replace: false)
                : new MealPlanRecipeDayInput(day.Day, day.Servings, day.Replace))],
            request.ExpectedRevision);

    public static StartMealPlanCommand ToStartMealPlanCommand(this StartMealPlanHttpRequest request, Guid userId, Guid planId) =>
        new(userId, planId, request.StartDate, request.ExpectedScheduleRevision);

    public static FinishMealPlanCommand ToFinishMealPlanCommand(this FinishMealPlanHttpRequest request, Guid userId, Guid planId) =>
        new(userId, planId, request.ExpectedScheduleRevision);

    extension(CreatePersonalMealPlanHttpRequest request) {
        public PreviewPersonalMealPlanQuery ToPreviewQuery(Guid userId) => new(userId, request.Name, request.ToMeals()) { Products = request.ToProducts() };
        public CreatePersonalMealPlanCommand ToCreateCommand(Guid userId) =>
            new(userId, request.Name, request.ToMeals(), request.ExpectedRevision) { Products = request.ToProducts() };

        private PersonalPlanProductInput[] ToProducts() =>
            [.. (request.Products ?? []).Select(item => item is null
                ? new PersonalPlanProductInput(0, string.Empty, Guid.Empty, 0, string.Empty, 0)
                : new PersonalPlanProductInput(item.Day, item.MealType, item.ProductId, item.Amount, item.ExpectedUnit, item.ExpectedRevision))];

        private PersonalPlanMealInput[] ToMeals() =>
            [.. request.Meals.Select(meal => meal is null
                ? new PersonalPlanMealInput(0, string.Empty, Guid.Empty, 0)
                : new PersonalPlanMealInput(meal.Day, meal.MealType, meal.RecipeId, meal.Servings))];
    }

    extension(PersonalPlanPreviewModel preview) {
        public PersonalPlanPreviewHttpResponse ToHttpResponse() => new(preview.Plan.ToHttpResponse(),
            [.. preview.Ingredients.Select(item =>
                new PersonalPlanIngredientHttpResponse(item.Name, item.Amount, item.Unit?.ToString(), item.Note))]);
    }

    extension(Guid userId) {
        public GetActiveMealPlanQuery ToActiveMealPlanQuery() => new(userId);
        public DeleteMealPlanCommand ToDeleteMealPlanCommand(Guid planId, string expectedScheduleRevision) =>
            new(userId, planId, expectedScheduleRevision);
        public GetMealPlansQuery ToQuery(string? dietType, int page, int limit, bool? isCurated = null) =>
            new(userId, dietType, page, limit, isCurated);
        public GetMealPlanByIdQuery ToGetByIdQuery(Guid planId) =>
            new(userId, planId);
        public AdoptMealPlanCommand ToAdoptCommand(Guid planId) =>
            new(userId, planId);
        public GenerateShoppingListCommand ToGenerateShoppingListCommand(Guid planId, int? fromDay = null, int? dayCount = null) =>
            new(userId, planId, fromDay, dayCount);
    }

    extension(IReadOnlyList<MealPlanSummaryModel> models) {
        public IReadOnlyList<MealPlanSummaryHttpResponse> ToHttpResponse(
        ) =>
                models.Select(m => m.ToHttpResponse()).ToList();
    }

    extension(MealPlanSummaryModel model) {
        private MealPlanSummaryHttpResponse ToHttpResponse() =>
                new(model.Id, model.Name, model.Description, model.DietType,
                    model.DurationDays, model.TargetCaloriesPerDay, model.IsCurated, model.TotalRecipes) {
                    SourcePlanId = model.SourcePlanId,
                    SavedPlanId = model.SavedPlanId,
                    StartDate = model.StartDate,
                    ScheduleRevision = model.ScheduleRevision,
                    AverageCaloriesPerDay = model.AverageCaloriesPerDay,
                    CoverImageUrl = model.CoverImageUrl,
                    TotalProducts = model.TotalProducts,
                    MealsPerDay = model.MealsPerDay,
                };
    }

    extension(MealPlanModel model) {
        public MealPlanHttpResponse ToHttpResponse() =>
                new(model.Id, model.Name, model.Description, model.DietType,
                    model.DurationDays, model.TargetCaloriesPerDay, model.IsCurated,
                    model.Days.Select(d => d.ToHttpResponse()).ToList()) {
                    Revision = model.Revision,
                    ScheduleRevision = model.ScheduleRevision,
                    SourcePlanId = model.SourcePlanId,
                    SavedPlanId = model.SavedPlanId,
                    StartDate = model.StartDate,
                    AverageCaloriesPerDay = model.AverageCaloriesPerDay,
                    CoverImageUrl = model.CoverImageUrl,
                };
    }

    extension(MealPlanDayModel day) {
        private MealPlanDayHttpResponse ToHttpResponse() =>
                new(day.Id, day.DayNumber,
                    day.Meals.Select(m => m.ToHttpResponse()).ToList()) {
                    Products = [.. day.Products.Select(p => new MealPlanProductHttpResponse(
                        p.Id, p.MealType, p.ProductId, p.Name, p.Amount, p.Unit, p.Calories, p.Proteins, p.Fats, p.Carbs,
                        p.MeasurementRevision, p.BaseAmount, p.CaloriesPerBase, p.ProteinsPerBase, p.FatsPerBase, p.CarbsPerBase))],
                    HasUnavailableMeals = day.HasUnavailableMeals,
                };
    }

    extension(MealPlanMealModel meal) {
        private MealPlanMealHttpResponse ToHttpResponse() =>
                new(meal.Id, meal.MealType, meal.RecipeId, meal.RecipeName,
                    meal.Servings, meal.Calories, meal.Proteins, meal.Fats, meal.Carbs) {
                    RecipeImageUrl = meal.RecipeImageUrl,
                    RecipeServingRevision = meal.RecipeServingRevision,
                };
    }
}
