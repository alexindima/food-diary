using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record PlannedMealSource(RecipeId RecipeId, MealType MealType, bool AlreadyLogged);
