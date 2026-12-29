using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

public sealed record FinishMealPlanHttpRequest([Required, MaxLength(64)] string ExpectedScheduleRevision);
