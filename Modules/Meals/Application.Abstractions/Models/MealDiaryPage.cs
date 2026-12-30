using FoodDiary.Modules.Meals.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

/// <summary>For day paging, TotalItems counts populated local dates. Items contains every match on the selected dates.</summary>
public sealed record MealDiaryPage(IReadOnlyList<MealProjectionReadModel> Items, int TotalItems);
