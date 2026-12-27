namespace FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

public enum AnalysisStatus {
    Pending = 1,
    Processing = 2,
    RetryScheduled = 3,
    Completed = 4,
    Cancelled = 5,
    InsufficientData = 6,
    Failed = 7,
    LinkedToTrial = 8,
}
