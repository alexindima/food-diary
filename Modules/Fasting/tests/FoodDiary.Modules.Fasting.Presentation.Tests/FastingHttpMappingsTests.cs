using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Fasting.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Fasting.Presentation.Mappings;
using FoodDiary.Modules.Fasting.Presentation.Requests;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Application.Commands.StartFasting;
using FoodDiary.Modules.Fasting.Application.Commands.EndFasting;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingHistory;
using FoodDiary.Modules.Fasting.Application.Commands.ExtendActiveFasting;
using FoodDiary.Modules.Fasting.Application.Commands.ReduceActiveFastingTarget;
using FoodDiary.Modules.Fasting.Application.Queries.GetCurrentFasting;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingOverview;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingStats;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingInsights;
using FoodDiary.Modules.Fasting.Presentation.Contracts.Responses;
using FoodDiary.Modules.Fasting.Presentation.Responses;

namespace FoodDiary.Modules.Fasting.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class FastingHttpMappingsTests {
    [Fact]
    public void StartFastingRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var started = new DateTime(2026, 4, 5, 22, 30, 0, DateTimeKind.Utc);
        var request = new StartFastingHttpRequest("Fast16Eat8", "Intermittent", 16, CyclicFastDays: null, CyclicEatDays: null,
            CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, "Feeling good", started);

        StartFastingCommand command = request.ToCommand(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal("Fast16Eat8", command.Protocol),
            () => Assert.Equal("Intermittent", command.PlanType),
            () => Assert.Equal(16, command.PlannedDurationHours),
            () => Assert.Equal(started, command.StartedAtUtc),
            () => Assert.Equal("Feeling good", command.Notes));
    }

    [Fact]
    public void StartFastingRequest_WithDefaults_MapsNullOptionals() {
        var userId = Guid.NewGuid();
        var request = new StartFastingHttpRequest("Fast18Eat6");

        StartFastingCommand command = request.ToCommand(userId);

        Assert.Null(command.PlannedDurationHours);
        Assert.Null(command.StartedAtUtc);
        Assert.Null(command.Notes);
    }

    [Fact]
    public void GetFastingHistoryQuery_MapsDateRange() {
        var userId = Guid.NewGuid();
        DateTime from = DateTime.UtcNow.AddDays(-30);
        DateTime to = DateTime.UtcNow;
        var httpQuery = new GetFastingHistoryHttpQuery(from, to);

        GetFastingHistoryQuery query = httpQuery.ToHistoryQuery(userId);

        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal(from, query.From),
            () => Assert.Equal(to, query.To));
    }

    [Fact]
    public void ExtendActiveFastingRequest_ToCommand_MapsFields() {
        var userId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var request = new ExtendActiveFastingHttpRequest(24);

        ExtendActiveFastingCommand command = request.ToExtendCommand(userId, sessionId, 7);

        Assert.Equal(sessionId, command.ExpectedSessionId);
        Assert.Equal(7, command.ExpectedDurationRevision);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(24, command.AdditionalHours);
    }

    [Fact]
    public void ReduceActiveFastingRequest_ToCommand_MapsFields() {
        var userId = Guid.NewGuid();
        var sessionId = Guid.NewGuid();
        var request = new ReduceActiveFastingTargetHttpRequest(8);

        ReduceActiveFastingTargetCommand command = request.ToReduceCommand(userId, sessionId, 7);

        Assert.Equal(sessionId, command.ExpectedSessionId);
        Assert.Equal(7, command.ExpectedDurationRevision);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(8, command.ReducedHours);
    }

    [Fact]
    public void OverviewQuery_ToQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetFastingOverviewQuery query = userId.ToOverviewQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void CurrentQuery_ToQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetCurrentFastingQuery query = userId.ToCurrentQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void EndFasting_ToCommand_MapsUserId() {
        var userId = Guid.NewGuid();

        var expectedSessionId = Guid.NewGuid();
        EndFastingCommand command = userId.ToEndCommand(expectedSessionId, 7);
        Assert.Equal(7, command.ExpectedDurationRevision);
        Assert.Equal(expectedSessionId, command.ExpectedSessionId);

        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public void FastingInsightsQueries_MapUserId() {
        var userId = Guid.NewGuid();

        GetFastingStatsQuery stats = userId.ToStatsQuery();
        GetFastingInsightsQuery insights = userId.ToInsightsQuery();

        Assert.Equal(userId, stats.UserId);
        Assert.Equal(userId, insights.UserId);
    }

    [Fact]
    public void SkipCyclicDay_ToCommand_MapsUserId() {
        var userId = Guid.NewGuid();

        var sessionId = Guid.NewGuid();
        var command = userId.ToSkipCyclicDayCommand(sessionId);

        Assert.Equal(sessionId, command.ExpectedSessionId);

        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public void PostponeCyclicDay_ToCommand_MapsUserId() {
        var userId = Guid.NewGuid();

        var sessionId = Guid.NewGuid();
        var command = userId.ToPostponeCyclicDayCommand(sessionId);

        Assert.Equal(sessionId, command.ExpectedSessionId);

        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public void FastingSessionModel_ToHttpResponse_MapsStatus() {
        var model = new FastingSessionModel(
            Guid.NewGuid(),
            DateTime.UtcNow.AddHours(-8),
            DateTime.UtcNow,
            16,
            8,
            24,
            "Fast16Eat8",
            "Intermittent",
            "FastingWindow",
            CyclicFastDays: null,
            CyclicEatDays: null,
            CyclicEatDayFastHours: null,
            CyclicEatDayEatingWindowHours: null,
            CyclicPhaseDayNumber: null,
            CyclicPhaseDayTotal: null,
            IsCompleted: true,
            "Interrupted",
            "Stopped early",
            DateTime.UtcNow.AddHours(-1),
            3,
            4,
            5,
            ["good"],
            "Hydration was fine",
            [
                new FastingCheckInModel(
                    Guid.NewGuid(),
                    DateTime.UtcNow.AddHours(-1),
                    3,
                    4,
                    5,
                    ["good"],
                    "Hydration was fine"),
            ],
            DurationRevision: 3);

        FastingSessionHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal("Interrupted", response.Status),
            () => Assert.True(response.IsCompleted),
            () => Assert.Equal(16, response.InitialPlannedDurationHours),
            () => Assert.Equal(8, response.AddedDurationHours),
            () => Assert.Equal(3, response.DurationRevision),
            () => Assert.Equal(24, response.PlannedDurationHours),
            () => Assert.Equal("Intermittent", response.PlanType),
            () => Assert.Equal("FastingWindow", response.OccurrenceKind),
            () => Assert.Null(response.CyclicPhaseDayNumber),
            () => Assert.Null(response.CyclicPhaseDayTotal),
            () => Assert.Equal(3, response.HungerLevel),
            () => Assert.Equal(4, response.EnergyLevel),
            () => Assert.Equal(5, response.MoodLevel),
            () => Assert.Equal(["good"], response.Symptoms),
            () => Assert.Equal("Hydration was fine", response.CheckInNotes));
        Assert.Single(response.CheckIns);
    }

    [Fact]
    public void FastingOverviewModel_ToHttpResponse_MapsNestedSections() {
        var sessionId = Guid.NewGuid();
        var model = new FastingOverviewModel(
            new FastingSessionModel(
                sessionId,
                DateTime.UtcNow.AddHours(-4),
                EndedAtUtc: null,
                16,
                0,
                16,
                "Fast16Eat8",
                "Intermittent",
                "FastingWindow",
                CyclicFastDays: null,
                CyclicEatDays: null,
                CyclicEatDayFastHours: null,
                CyclicEatDayEatingWindowHours: null,
                CyclicPhaseDayNumber: null,
                CyclicPhaseDayTotal: null,
                IsCompleted: false,
                "Active",
                Notes: null,
                CheckInAtUtc: null,
                HungerLevel: null,
                EnergyLevel: null,
                MoodLevel: null,
                [],
                CheckInNotes: null,
                []),
            new FastingStatsModel(5, 2, 18.4, 66.7, 50.0, DateTime.UtcNow.AddHours(-2), "dizziness") { EndedFastCountLast30Days = 6 },
            new FastingInsightsModel(
                [
                    new FastingMessageModel("mid", "FASTING.PROMPTS.MID_TITLE", "FASTING.PROMPTS.MID_BODY", "neutral"),
                ],
                [
                    new FastingMessageModel("positive", "FASTING.INSIGHTS.POSITIVE_TITLE", "FASTING.INSIGHTS.POSITIVE_BODY", "positive"),
                ]),
            new PagedResponse<FastingSessionModel>(
                [],
                1,
                10,
                0,
                0)) { Week = [new FastingDayModel(new DateOnly(2026, 4, 6), 14.5, 2, 1, 2)] };

        FastingOverviewHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(sessionId, response.CurrentSession!.Id),
            () => Assert.Equal(5, response.Stats.TotalCompleted),
            () => Assert.Equal(6, response.Stats.EndedFastCountLast30Days),
            () => Assert.Equal(66.7, response.Stats.CompletionRateLast30Days),
            () => Assert.Equal("dizziness", response.Stats.TopSymptom));
        Assert.Single(response.Insights.Alerts);
        Assert.Single(response.Insights.Insights);
        Assert.Equal(1, response.History.Page);
        Assert.Equal(new FastingDayHttpResponse(new DateOnly(2026, 4, 6), 14.5, 2, 1, 2), Assert.Single(response.Week));
    }
}
