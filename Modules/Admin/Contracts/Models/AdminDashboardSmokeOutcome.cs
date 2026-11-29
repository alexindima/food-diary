namespace FoodDiary.Modules.Admin.Contracts.Models;

public enum AdminDashboardSmokeOutcome {
    NotRun = 0,
    Succeeded = 1,
    AccountRejected = 2,
    InProgress = 3,
    HttpFailure = 4,
    InvalidResponse = 5,
    TransportFailure = 6,
    TimedOut = 7,
}
