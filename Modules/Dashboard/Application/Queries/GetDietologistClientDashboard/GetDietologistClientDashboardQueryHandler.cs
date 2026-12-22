using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Dietologist.Contracts.Common;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard;

public sealed class GetDietologistClientDashboardQueryHandler(
    IDietologistDashboardAccessService accessService,
    IDashboardSnapshotBuilder snapshotBuilder,
    IAuditEntryWriter auditWriter,
    IUnitOfWork unitOfWork,
    ICurrentUserAccessService currentUserAccessService)
    : IQueryHandler<GetDietologistClientDashboardQuery, Result<DashboardSnapshotModel>> {
    public async Task<Result<DashboardSnapshotModel>> Handle(
        GetDietologistClientDashboardQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> dietologistResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, currentUserAccessService, cancellationToken);
        if (dietologistResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<DashboardSnapshotModel>(dietologistResult);
        }

        Result<UserId> clientResult = UserIdParser.Parse(
            query.ClientUserId,
            Errors.Validation.Invalid(nameof(query.ClientUserId), "Client user id must not be empty."));
        if (clientResult.IsFailure) {
            return UserIdParser.ToFailure<DashboardSnapshotModel>(clientResult);
        }

        Result<DietologistPermissionsReadModel> permissionsResult = await accessService.GetPermissionsAsync(
            dietologistResult.Value, clientResult.Value, cancellationToken);
        if (permissionsResult.IsFailure) {
            return Result.Failure<DashboardSnapshotModel>(permissionsResult.Error);
        }

        DietologistPermissionsReadModel permissions = permissionsResult.Value;
        Result<DashboardSnapshotModel> dashboardResult = await snapshotBuilder.BuildAsync(
            new DashboardSnapshotRequest(
                query.ClientUserId,
                query.Date,
                query.DateTo,
                query.Locale,
                query.TrendDays,
                query.Page,
                query.PageSize,
                new DashboardSnapshotSections(
                    permissions.ShareStatistics,
                    permissions.ShareMeals,
                    permissions.ShareWeight,
                    permissions.ShareWaist,
                    permissions.ShareHydration,
                    permissions.ShareFasting,
                    IncludeAdvice: false,
                    IncludeLayout: false,
                    IncludeExercise: false,
                    IncludeTdee: false,
                    IncludeCycle: false),
                UseUserTimeZone: true),
            cancellationToken);
        if (dashboardResult.IsFailure) {
            return dashboardResult;
        }

        await RecordRequiredAccessAuditAsync(
            dietologistResult.Value,
            query.ClientUserId,
            cancellationToken);
        return Result.Success(ApplyPermissions(dashboardResult.Value, permissions));
    }

    private async Task RecordRequiredAccessAuditAsync(
        UserId dietologistUserId,
        Guid clientUserId,
        CancellationToken cancellationToken) {
        await auditWriter.AddAsync(
            dietologistUserId,
            clientUserId,
            "dietologist.dashboard.accessed",
            "ClientDashboard",
            clientUserId.ToString(),
            metadata: null,
            cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    private static DashboardSnapshotModel ApplyPermissions(
        DashboardSnapshotModel dashboard,
        DietologistPermissionsReadModel permissions) =>
        dashboard with {
            DailyGoal = permissions.ShareStatistics && permissions.ShareGoals ? dashboard.DailyGoal : 0,
            WeeklyCalorieGoal = permissions.ShareStatistics && permissions.ShareGoals ? dashboard.WeeklyCalorieGoal : 0,
            Statistics = permissions.ShareStatistics
                ? dashboard.Statistics with {
                    ProteinGoal = permissions.ShareGoals ? dashboard.Statistics.ProteinGoal : null,
                    FatGoal = permissions.ShareGoals ? dashboard.Statistics.FatGoal : null,
                    CarbGoal = permissions.ShareGoals ? dashboard.Statistics.CarbGoal : null,
                    FiberGoal = permissions.ShareGoals ? dashboard.Statistics.FiberGoal : null,
                }
                : new DashboardStatisticsModel(
                    TotalCalories: 0,
                    AverageProteins: 0,
                    AverageFats: 0,
                    AverageCarbs: 0,
                    AverageFiber: 0,
                    ProteinGoal: null,
                    FatGoal: null,
                    CarbGoal: null,
                    FiberGoal: null),
            WeeklyCalories = FilterWeeklyCalories(dashboard.WeeklyCalories, permissions),
            Weight = permissions.ShareWeight
                ? dashboard.Weight with { DesiredWeightKg = permissions.ShareGoals ? dashboard.Weight.DesiredWeightKg : null }
                : new DashboardWeightModel(Latest: null, Previous: null, DesiredWeightKg: null),
            Waist = permissions.ShareWaist
                ? dashboard.Waist with { DesiredWaistCm = permissions.ShareGoals ? dashboard.Waist.DesiredWaistCm : null }
                : new DashboardWaistModel(Latest: null, Previous: null, DesiredWaistCm: null),
            Meals = permissions.ShareMeals ? dashboard.Meals : new DashboardMealsModel([], 0),
            Hydration = permissions.ShareHydration && dashboard.Hydration is not null
                ? dashboard.Hydration with { GoalMl = permissions.ShareGoals ? dashboard.Hydration.GoalMl : null }
                : null,
            Advice = null,
            HydrationHistory = permissions.ShareHydration ? dashboard.HydrationHistory : null,
            CurrentFastingSession = permissions.ShareFasting ? dashboard.CurrentFastingSession : null,
            WeightTrend = permissions.ShareWeight ? dashboard.WeightTrend : [],
            WaistTrend = permissions.ShareWaist ? dashboard.WaistTrend : [],
            DashboardLayout = null,
            CaloriesBurned = 0,
            TdeeInsight = null,
            CurrentCycle = null,
        };

    private static IReadOnlyList<DailyCaloriesModel> FilterWeeklyCalories(
        IReadOnlyList<DailyCaloriesModel> days, DietologistPermissionsReadModel permissions) {
        if (!permissions.ShareStatistics) {
            return [];
        }

        return permissions.ShareGoals ? days : [.. days.Select(day =>
            new DailyCaloriesModel(day.Date, day.Calories, day.Proteins, day.Fats, day.Carbs, day.Fiber))];
    }
}
