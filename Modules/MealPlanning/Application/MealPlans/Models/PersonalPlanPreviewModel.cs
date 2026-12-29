using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record PersonalPlanPreviewModel(MealPlanModel Plan, IReadOnlyList<ShoppingListCreationItem> Ingredients);
