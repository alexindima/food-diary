namespace FoodDiary.Modules.Notifications.Contracts.Common;

public sealed record WeeklyAnalysisPushDecision {
    private WeeklyAnalysisPushDecision(bool allowed, DateTime? deferredUntilUtc) {
        Allowed = allowed;
        DeferredUntilUtc = deferredUntilUtc;
    }

    public bool Allowed { get; }
    public DateTime? DeferredUntilUtc { get; }
    public static WeeklyAnalysisPushDecision Skip { get; } = new(allowed: false, deferredUntilUtc: null);
    public static WeeklyAnalysisPushDecision Send { get; } = new(allowed: true, deferredUntilUtc: null);
    public static WeeklyAnalysisPushDecision Defer(DateTime untilUtc) => new(allowed: false, untilUtc);
}
