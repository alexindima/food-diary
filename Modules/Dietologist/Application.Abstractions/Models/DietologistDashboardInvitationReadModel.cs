namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record DietologistDashboardInvitationReadModel(
    Guid InvitationId,
    bool ShareMeals,
    bool ShareStatistics,
    bool ShareWeight,
    bool ShareWaist,
    bool ShareGoals,
    bool ShareHydration,
    bool ShareFasting);
