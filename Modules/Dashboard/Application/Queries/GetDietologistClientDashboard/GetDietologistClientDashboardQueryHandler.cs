using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Dietologist.Contracts.Common;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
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

        Result<DietologistDashboardAccess> accessResult = await accessService.GetAccessAsync(
            dietologistResult.Value, clientResult.Value, cancellationToken);
        if (accessResult.IsFailure) {
            return Result.Failure<DashboardSnapshotModel>(accessResult.Error);
        }

        DietologistDashboardAccess access = accessResult.Value;
        bool compare = query.ComparePrevious && (access.Statistics || access.Weight || access.Waist || access.Hydration || access.Fasting);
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
                    access.Statistics,
                    access.Meals,
                    access.Weight,
                    access.Waist,
                    access.Hydration,
                    access.Fasting,
                    IncludeAdvice: false,
                    IncludeLayout: false,
                    IncludeExercise: false,
                    IncludeTdee: false,
                    IncludeCycle: false,
                    ComparePrevious: compare),
                UseUserTimeZone: true, ForDietologist: true),
            cancellationToken);
        if (dashboardResult.IsFailure) {
            return dashboardResult;
        }

        // Recheck after BuildAsync has left its repeatable-read snapshot.
        Result current = await accessService.EnsureCurrentAsync(
            dietologistResult.Value, clientResult.Value, access, cancellationToken);
        if (current.IsFailure) {
            return Result.Failure<DashboardSnapshotModel>(current.Error);
        }

        await RecordRequiredAccessAuditAsync(
            dietologistResult.Value,
            query.ClientUserId,
            cancellationToken);
        return Result.Success(DietologistDashboardProjection.Create(dashboardResult.Value, access, compare));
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
}
