using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;

public static class MealPlanMappings {
    // Both aggregate and read projections are ordered by day, meal type and identity in ToModel.
    // Never issue an edit revision for a plan whose hidden slots could appear empty in the editor.
    internal static MealPlanModel WithPersonalRevision(this MealPlanModel plan, Guid owner) {
        if (plan.IsCurated || plan.Days.Any(day => day.HasUnavailableMeals ||
            day.Meals.Any(meal => meal.RecipeServingRevision is null))) {
            return plan;
        }
        byte[] state = JsonSerializer.SerializeToUtf8Bytes(new {
            version = 1, owner, plan.Id, plan.SourcePlanId, plan.Name, plan.Description, plan.DietType, plan.DurationDays,
            plan.TargetCaloriesPerDay, plan.StartDate, plan.ScheduleRevision, plan.Days,
        });
        return plan with { Revision = Convert.ToHexStringLower(SHA256.HashData(state)) };
    }

    extension(MealPlan plan) {
        public MealPlanModel ToModel(IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>? recipes = null) {
            var model = new MealPlanModel(
                plan.Id.Value, plan.Name, plan.Description, plan.DietType.ToString(), plan.DurationDays,
                plan.TargetCaloriesPerDay, plan.IsCurated,
                [.. plan.Days.OrderBy(day => day.DayNumber).Select(day => new MealPlanDayModel(
                    day.Id.Value, day.DayNumber, OrderMeals(day.Meals
                        .Where(meal => plan.UserId is null || meal.RecipeSnapshot is not null)
                        .Select(meal => meal.ToModel(recipes?.GetValueOrDefault(meal.RecipeId) ?? meal.RecipeSnapshot)))) {
                    HasUnavailableMeals = day.Meals.Any(meal => meal.RecipeSnapshot is null && recipes?.ContainsKey(meal.RecipeId) != true),
                })]) {
                SourcePlanId = plan.SourcePlanId?.Value,
                SavedPlanId = plan.UserId.HasValue ? plan.Id.Value : null,
                StartDate = plan.StartDate,
                ScheduleRevision = MealPlanScheduleRevision.Compute(plan.Id.Value, plan.StartDate, plan.ModifiedOnUtc),
            };
            return WithOverview(model);
        }

        public MealPlanSummaryModel ToSummaryModel() =>
            new(plan.Id.Value, plan.Name, plan.Description, plan.DietType.ToString(), plan.DurationDays,
                plan.TargetCaloriesPerDay, plan.IsCurated,
                plan.Days.SelectMany(day => day.Meals).Select(meal => meal.RecipeId).Distinct().Count()) {
                SourcePlanId = plan.SourcePlanId?.Value,
                SavedPlanId = plan.UserId.HasValue ? plan.Id.Value : null,
                StartDate = plan.StartDate,
                ScheduleRevision = MealPlanScheduleRevision.Compute(plan.Id.Value, plan.StartDate, plan.ModifiedOnUtc),
            };
    }

    extension(MealPlanReadModel plan) {
        public MealPlanModel ToModel() {
            var model = new MealPlanModel(plan.Id, plan.Name, plan.Description, plan.DietType, plan.DurationDays,
                plan.TargetCaloriesPerDay, plan.IsCurated,
                [.. plan.Days.OrderBy(day => day.DayNumber).Select(day => new MealPlanDayModel(
                    day.Id, day.DayNumber, OrderMeals(day.Meals.Select(meal => meal.ToModel()))) {
                    HasUnavailableMeals = day.HasUnavailableMeals,
                })]) {
                SourcePlanId = plan.SourcePlanId,
                SavedPlanId = plan.SavedPlanId,
                StartDate = plan.StartDate,
                ScheduleRevision = plan.ScheduleRevision,
            };
            return WithOverview(model);
        }
    }

    extension(MealPlanSummaryReadModel plan) {
        public MealPlanSummaryModel ToSummaryModel() =>
            new(plan.Id, plan.Name, plan.Description, plan.DietType, plan.DurationDays, plan.TargetCaloriesPerDay,
                plan.IsCurated, plan.TotalRecipes) {
                SourcePlanId = plan.SourcePlanId,
                SavedPlanId = plan.SavedPlanId,
                StartDate = plan.StartDate,
                ScheduleRevision = plan.ScheduleRevision,
                AverageCaloriesPerDay = plan.AverageCaloriesPerDay,
                CoverImageUrl = plan.CoverImageUrl,
                MealsPerDay = plan.MealsPerDay,
            };
    }

    private static MealPlanModel WithOverview(MealPlanModel model) {
        MealPlanMealModel[] meals = [.. model.Days.SelectMany(day => day.Meals)];
        bool complete = model.DurationDays > 0 && model.Days.Count == model.DurationDays
            && model.Days.All(day => !day.HasUnavailableMeals && day.Meals.Count > 0) && meals.All(meal => meal.Calories.HasValue);
        return model with {
            CoverImageUrl = meals.Select(meal => meal.RecipeImageUrl).FirstOrDefault(url => !string.IsNullOrWhiteSpace(url)),
            AverageCaloriesPerDay = complete
                ? Math.Round(meals.Sum(meal => meal.Calories!.Value) / model.DurationDays, 1, MidpointRounding.ToEven)
                : null,
        };
    }

    private static MealPlanMealModel[] OrderMeals(IEnumerable<MealPlanMealModel> meals) =>
        [.. meals.OrderBy(meal => meal.MealType switch {
            nameof(MealType.Breakfast) => 0,
            nameof(MealType.Lunch) => 1,
            nameof(MealType.Snack) => 2,
            nameof(MealType.Dinner) => 3,
            _ => 4,
        }).ThenBy(meal => meal.Id)];

    private static MealPlanMealModel ToModel(this MealPlanMeal meal, MealPlanRecipeSnapshot? recipe) =>
        new MealPlanMealReadModel(meal.Id.Value, meal.MealType.ToString(), meal.RecipeId.Value, recipe?.Name,
            meal.Servings, recipe?.Servings ?? 1, recipe?.TotalCalories, recipe?.TotalProteins, recipe?.TotalFats, recipe?.TotalCarbs) {
            RecipeImageUrl = recipe?.ImageUrl,
            RecipeServingRevision = recipe?.ServingRevision,
        }.ToModel();

    private static MealPlanMealModel ToModel(this MealPlanMealReadModel meal) {
        double multiplier = (double)meal.Servings / Math.Max(1, meal.RecipeServings);
        return new MealPlanMealModel(
            meal.Id, meal.MealType, meal.RecipeId, meal.RecipeName, meal.Servings,
            Scale(meal.RecipeTotalCalories), Scale(meal.RecipeTotalProteins),
            Scale(meal.RecipeTotalFats), Scale(meal.RecipeTotalCarbs)) {
            RecipeImageUrl = meal.RecipeImageUrl,
            RecipeServingRevision = meal.RecipeServingRevision,
        };

        double? Scale(double? amount) =>
            amount.HasValue ? Math.Round(amount.Value * multiplier, 1, MidpointRounding.ToEven) : null;
    }
}
