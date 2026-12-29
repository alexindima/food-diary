using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

public sealed record MealPlanRecipeDayHttpRequest(
    [Range(1, PlanDurationDays.MaximumDays)] int Day,
    [Range(1, 100)] int Servings,
    [property: JsonRequired] bool Replace);
