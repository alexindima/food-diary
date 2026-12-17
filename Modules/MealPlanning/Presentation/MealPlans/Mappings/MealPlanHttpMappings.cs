using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.DeleteMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlanById;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;

public static class MealPlanHttpMappings {
    extension(Guid userId) {
        public DeleteMealPlanCommand ToDeleteMealPlanCommand(Guid planId) => new(userId, planId);
        public GetMealPlansQuery ToQuery(string? dietType, int page, int limit, bool? isCurated = null) =>
            new(userId, dietType, page, limit, isCurated);
        public GetMealPlanByIdQuery ToGetByIdQuery(Guid planId) =>
            new(userId, planId);
        public AdoptMealPlanCommand ToAdoptCommand(Guid planId) =>
            new(userId, planId);
        public GenerateShoppingListCommand ToGenerateShoppingListCommand(Guid planId) =>
            new(userId, planId);
    }

    extension(IReadOnlyList<MealPlanSummaryModel> models) {
        public IReadOnlyList<MealPlanSummaryHttpResponse> ToHttpResponse(
        ) =>
                models.Select(m => m.ToHttpResponse()).ToList();
    }

    extension(MealPlanSummaryModel model) {
        private MealPlanSummaryHttpResponse ToHttpResponse() =>
                new(model.Id, model.Name, model.Description, model.DietType,
                    model.DurationDays, model.TargetCaloriesPerDay, model.IsCurated, model.TotalRecipes);
    }

    extension(MealPlanModel model) {
        public MealPlanHttpResponse ToHttpResponse() =>
                new(model.Id, model.Name, model.Description, model.DietType,
                    model.DurationDays, model.TargetCaloriesPerDay, model.IsCurated,
                    model.Days.Select(d => d.ToHttpResponse()).ToList()) { Revision = model.Revision };
    }

    extension(MealPlanDayModel day) {
        private MealPlanDayHttpResponse ToHttpResponse() =>
                new(day.Id, day.DayNumber,
                    day.Meals.Select(m => m.ToHttpResponse()).ToList());
    }

    extension(MealPlanMealModel meal) {
        private MealPlanMealHttpResponse ToHttpResponse() =>
                new(meal.Id, meal.MealType, meal.RecipeId, meal.RecipeName,
                    meal.Servings, meal.Calories, meal.Proteins, meal.Fats, meal.Carbs);
    }
}
