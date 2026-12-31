using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record MealRecipeSourceReadModel(
    string Name,
    string? ImageUrl,
    int Servings,
    double? TotalCalories,
    double? TotalProteins,
    double? TotalFats,
    double? TotalCarbs,
    double? TotalFiber,
    double? TotalAlcohol) {
    public double? TotalGrams { get; init; }
    public ProductNutrient UnknownNutrients { get; init; }
}
