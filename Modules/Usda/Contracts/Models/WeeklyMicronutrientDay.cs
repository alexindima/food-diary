namespace FoodDiary.Modules.Usda.Contracts.Models;

// Amount and the general adult FDA Daily Value are in the unit encoded in Metric.
public sealed record WeeklyMicronutrientDay(DateOnly Date, string Metric, double Amount, double Reference);
