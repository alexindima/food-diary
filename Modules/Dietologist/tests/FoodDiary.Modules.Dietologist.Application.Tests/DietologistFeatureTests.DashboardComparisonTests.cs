using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard;
using FoodDiary.Results;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

public partial class DietologistFeatureTests {
    [Theory]
    [InlineData(true, true)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task GetClientDashboard_ComparisonUsesIndividualPermissionsAndRequiresExplicitRequest(bool compare, bool statistics) {
        var dietologistId = UserId.New();
        var clientId = UserId.New();
        var permissions = new DietologistPermissions(ShareMeals: false, ShareStatistics: statistics, ShareWeight: true,
            ShareWaist: false, ShareGoals: false, ShareHydration: true, ShareProfile: false, ShareFasting: false);
        var invitations = new InMemoryInvitationRepository();
        invitations.Seed(CreateAcceptedInvitation(clientId, dietologistId, permissions));
        var users = new InMemoryUserRepository();
        users.Seed(CreateUser(dietologistId, "diet@example.com"));
        var day = new DateOnly(2026, 3, 8);
        var metrics = new DashboardPeriodMetricsModel(new(70, 1), new(85, 1), new(1250, 1), new(800, 1));
        var comparison = new DashboardComparisonModel(day, day, [new(day, 2000, HasMeals: true)], 90, 70, 200, 20, metrics, metrics);
        var builder = new RecordingDashboardSnapshotBuilder(CreateDashboardSnapshot() with { Comparison = comparison });
        GetDietologistClientDashboardQueryHandler handler = CreateGetClientDashboardHandler(invitations, builder, users);

        Result<DashboardSnapshotModel> result = await handler.Handle(new GetDietologistClientDashboardQuery(dietologistId.Value, clientId.Value,
            new DateTime(2026, 3, 9), DateTo: null, 1, 10, "en", 7, compare), CancellationToken.None);

        DashboardSnapshotModel dashboard = ResultAssert.Success(result);
        DashboardSnapshotSections sections = Assert.IsType<DashboardSnapshotSections>(builder.LastRequest?.Sections);
        Assert.Equal(compare, sections.ComparePrevious);
        if (!compare) {
            Assert.Null(dashboard.Comparison);
            return;
        }
        DashboardComparisonModel visible = Assert.IsType<DashboardComparisonModel>(dashboard.Comparison);
        if (statistics) {
            Assert.Equal(Assert.Single(comparison.Days), Assert.Single(visible.Days));
        } else {
            Assert.Empty(visible.Days);
        }
        Assert.Equal(statistics ? 90 : (double?)null, visible.AverageProteins);
        Assert.Equal(statistics ? 70 : (double?)null, visible.AverageFats);
        Assert.Equal(statistics ? 200 : (double?)null, visible.AverageCarbs);
        Assert.Equal(statistics ? 20 : (double?)null, visible.AverageFiber);
        var allowed = new DashboardPeriodMetricsModel(metrics.Weight, Waist: null, metrics.Hydration, Fasting: null);
        Assert.Equal(allowed, visible.CurrentMetrics);
        Assert.Equal(allowed, visible.PreviousMetrics);
    }
}
