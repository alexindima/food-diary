namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed record AnalysisReservation(Guid? TrialId, Guid? WeekId) {
    public static AnalysisReservation None { get; } = new(TrialId: null, WeekId: null);
}
