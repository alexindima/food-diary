using FoodDiary.Presentation.Api.Policies;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record GetPlannedMealsHttpQuery(
    [BindRequired] DateOnly Date,
    DateOnly? ToDate = null,
    [OpenApiNumericRange(1, 1000)] int Limit = 1000);
