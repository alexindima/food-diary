using FoodDiary.Modules.Fasting.Application.Commands.EndFasting;
using FoodDiary.Modules.Fasting.Application.Commands.ExtendActiveFasting;
using FoodDiary.Modules.Fasting.Application.Commands.PostponeCyclicDay;
using FoodDiary.Modules.Fasting.Application.Commands.ReduceActiveFastingTarget;
using FoodDiary.Modules.Fasting.Application.Commands.SkipCyclicDay;
using FoodDiary.Modules.Fasting.Application.Commands.StartFasting;
using FoodDiary.Modules.Fasting.Application.Commands.UpdateCurrentFastingCheckIn;
using FoodDiary.Modules.Fasting.Application.Queries.GetCurrentFasting;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingHistory;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingInsights;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingOverview;
using FoodDiary.Modules.Fasting.Application.Queries.GetFastingStats;
using FoodDiary.Modules.Fasting.Presentation.Requests;

namespace FoodDiary.Modules.Fasting.Presentation.Mappings;

public static class FastingHttpMappings {
    extension(StartFastingHttpRequest request) {
        public StartFastingCommand ToCommand(Guid userId) =>
                new(
                    userId,
                    request.Protocol,
                    request.PlanType,
                    request.PlannedDurationHours,
                    request.CyclicFastDays,
                    request.CyclicEatDays,
                    request.CyclicEatDayFastHours,
                    request.CyclicEatDayEatingWindowHours,
                    request.Notes,
                    request.StartedAtUtc);
    }

    extension(Guid userId) {
        public EndFastingCommand ToEndCommand(Guid expectedSessionId, int expectedDurationRevision) =>
            new(userId, expectedSessionId, expectedDurationRevision);
        public SkipCyclicDayCommand ToSkipCyclicDayCommand(Guid expectedSessionId) => new(userId, expectedSessionId);
        public PostponeCyclicDayCommand ToPostponeCyclicDayCommand(Guid expectedSessionId) => new(userId, expectedSessionId);
    }

    extension(ExtendActiveFastingHttpRequest request) {
        public ExtendActiveFastingCommand ToExtendCommand(Guid userId, Guid expectedSessionId, int expectedDurationRevision) =>
                new(userId, request.AdditionalHours, expectedSessionId, expectedDurationRevision);
    }

    extension(ReduceActiveFastingTargetHttpRequest request) {
        public ReduceActiveFastingTargetCommand ToReduceCommand(Guid userId, Guid expectedSessionId, int expectedDurationRevision) =>
                new(userId, request.ReducedHours, expectedSessionId, expectedDurationRevision);
    }

    extension(UpdateFastingCheckInHttpRequest request) {
        public UpdateCurrentFastingCheckInCommand ToCheckInCommand(Guid userId, Guid expectedSessionId, int expectedCheckInCount) =>
                new(userId, request.HungerLevel, request.EnergyLevel, request.MoodLevel, request.Symptoms, request.CheckInNotes, expectedSessionId, expectedCheckInCount);
    }

    extension(Guid userId) {
        public GetCurrentFastingQuery ToCurrentQuery() => new(userId);
        public GetFastingOverviewQuery ToOverviewQuery() => new(userId);
    }

    extension(GetFastingHistoryHttpQuery query) {
        public GetFastingHistoryQuery ToHistoryQuery(Guid userId) =>
                new(userId, query.From, query.To, query.Page, query.Limit, query.SessionId);
    }

    extension(Guid userId) {
        public GetFastingStatsQuery ToStatsQuery() => new(userId);
        public GetFastingInsightsQuery ToInsightsQuery() => new(userId);
    }
}
