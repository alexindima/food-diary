namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminDashboardSmokeStep(AdminDashboardSmokeOutcome Outcome, int? HttpStatus = null, long? DurationMilliseconds = null);
