namespace FoodDiary.Modules.Dietologist.Contracts.Models;

public sealed record DietologistDashboardAccess(
    Guid InvitationId,
    bool Statistics,
    bool Meals,
    bool Weight,
    bool Waist,
    bool Hydration,
    bool Fasting,
    bool NutritionGoals,
    bool WeightGoal,
    bool WaistGoal,
    bool HydrationGoal);
