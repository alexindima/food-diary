namespace FoodDiary.Modules.Usda.Contracts.Models;

// An uncovered item or meal is retained with a null FdcId so its day cannot be reported as complete.
public sealed record UsdaWeeklyPortion(DateTime AtUtc, double Grams, int? FdcId);
