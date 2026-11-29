namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminDashboardSmokeResult(
    bool Enabled,
    AdminDashboardSmokeStep Login,
    AdminDashboardSmokeStep Dashboard,
    AdminDashboardSmokeStep Logout) {
    public bool Ready => Enabled && Login.Outcome == AdminDashboardSmokeOutcome.Succeeded &&
        Dashboard.Outcome == AdminDashboardSmokeOutcome.Succeeded && Logout.Outcome == AdminDashboardSmokeOutcome.Succeeded;

    public static AdminDashboardSmokeResult NotRun(bool enabled, AdminDashboardSmokeOutcome login = AdminDashboardSmokeOutcome.NotRun) =>
        new(enabled, new AdminDashboardSmokeStep(login), new AdminDashboardSmokeStep(AdminDashboardSmokeOutcome.NotRun),
            new AdminDashboardSmokeStep(AdminDashboardSmokeOutcome.NotRun));
}
