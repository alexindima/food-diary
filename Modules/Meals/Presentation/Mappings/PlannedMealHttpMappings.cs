using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Commands.CreatePlannedMeal;
using FoodDiary.Modules.Meals.Application.Commands.CreatePlannedProduct;
using FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedProduct;
using FoodDiary.Modules.Meals.Application.Queries.GetPlannedMeals;
using FoodDiary.Modules.Meals.Application.Queries.GetPlannedProducts;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;

namespace FoodDiary.Modules.Meals.Presentation.Mappings;

public static class PlannedMealHttpMappings {
    extension(GetPlannedMealsHttpQuery query) {
        public GetPlannedMealsQuery ToQuery(Guid userId) => new(userId, query.Date, query.ToDate, query.Limit);

        public GetPlannedProductsQuery ToProductQuery(Guid userId) => new(userId, query.Date, query.ToDate, query.Limit);
    }

    extension(CreatePlannedMealHttpRequest request) {
        public CreatePlannedMealCommand ToCommand(Guid userId) =>
            new(userId, request.PlanMealId, request.Date, request.RecipeId, request.ExpectedRecipeRevision, request.Servings);
    }

    extension(UpdatePlannedMealHttpRequest request) {
        public UpdatePlannedMealCommand ToCommand(Guid userId, Guid id, string expectedRevision) =>
            new(userId, id, expectedRevision, request.Servings);
    }

    extension(CreatePlannedProductHttpRequest request) {
        public CreatePlannedProductCommand ToCommand(Guid userId) =>
            new(userId, request.PlanProductId, request.ProductId, request.Date, request.Amount,
                request.ExpectedUnit, request.ExpectedMeasurementRevision);
    }

    extension(UpdatePlannedProductHttpRequest request) {
        public UpdatePlannedProductCommand ToCommand(Guid userId, Guid id, string expectedRevision) =>
            new(userId, id, expectedRevision, request.Amount);
    }

    extension(Guid id) {
        public DeleteMealCommand ToDeletePlannedMealCommand(Guid userId, string expectedRevision) =>
            new(userId, id) { ExpectedPlanEntryRevision = expectedRevision ?? string.Empty };
    }

    extension(PlannedMealEntry entry) {
        public PlannedMealHttpResponse ToHttpResponse() =>
            new(entry.MealId, entry.PlanMealId, entry.Date, entry.RecipeId, entry.Servings, entry.Revision,
                entry.CaloriesPerServing, entry.ProteinsPerServing, entry.FatsPerServing, entry.CarbsPerServing,
                entry.CanRemoveFromPlan);
    }

    extension(PlannedProductEntry entry) {
        public PlannedProductHttpResponse ToHttpResponse() =>
            new(entry.MealId, entry.PlanProductId, entry.ProductId, entry.Date, entry.Amount, entry.Unit, entry.Revision,
                entry.BaseAmount, entry.CaloriesPerBase, entry.ProteinsPerBase, entry.FatsPerBase, entry.CarbsPerBase,
                entry.CanRemoveFromPlan);
    }
}
