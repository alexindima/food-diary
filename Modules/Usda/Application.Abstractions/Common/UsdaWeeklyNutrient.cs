namespace FoodDiary.Modules.Usda.Application.Abstractions.Common;

public sealed record UsdaWeeklyNutrient(int FdcId, int NutrientId, double PerHundredGrams, string Unit,
    double Reference, string ReferenceUnit);
