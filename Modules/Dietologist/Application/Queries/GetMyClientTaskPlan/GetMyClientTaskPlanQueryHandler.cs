using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTaskPlan;

public sealed class GetMyClientTaskPlanQueryHandler(
    IClientTaskReadModelRepository tasks,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider timeProvider,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetMyClientTaskPlanQuery, Result<ClientTaskPlanModel>> {
    // Three task pages, a time zone lookup for the calendar and an optional history check.
    private static readonly ReadSnapshotBudget PlanBudget = new(TimeSpan.FromSeconds(5), MaximumQueries: 5);

    public async Task<Result<ClientTaskPlanModel>> Handle(GetMyClientTaskPlanQuery query, CancellationToken cancellationToken) {
        Result<UserId> userId = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, currentUserAccessService, cancellationToken);
        if (userId.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ClientTaskPlanModel>(userId);
        }

        // A local calendar week can exceed seven UTC days when the clocks change.
        if (query.FromUtc.Kind != DateTimeKind.Utc || query.ToUtc.Kind != DateTimeKind.Utc ||
            query.ToUtc <= query.FromUtc || query.ToUtc - query.FromUtc > TimeSpan.FromDays(8)) {
            return Result.Failure<ClientTaskPlanModel>(Errors.Validation.Invalid(
                nameof(query.ToUtc), "The UTC interval must be positive and at most eight days."));
        }
        if (query.Limit is < 1 or > PaginationPolicy.MaxPageSize) {
            return Result.Failure<ClientTaskPlanModel>(Errors.Validation.Invalid(
                nameof(query.Limit), $"Limit must be between 1 and {PaginationPolicy.MaxPageSize}."));
        }

        return await snapshots.ExecuteAsync(PlanBudget, token => ReadAsync(userId.Value, query, token), cancellationToken);
    }

    private async Task<Result<ClientTaskPlanModel>> ReadAsync(
        UserId userId, GetMyClientTaskPlanQuery query, CancellationToken cancellationToken) {
        IReadOnlyList<ClientTaskReadModel> nearest = await tasks.GetByClientAsync(
            userId, page: 1, limit: 1, new ClientTaskFilter(Archived: false, OpenOnly: true), cancellationToken);
        IReadOnlyList<ClientTaskReadModel> undated = await tasks.GetByClientAsync(
            userId, page: 1, query.Limit, new ClientTaskFilter(Archived: false, UndatedOnly: true), cancellationToken);
        IReadOnlyList<ClientTaskReadModel> scheduled = await tasks.GetByClientAsync(
            userId, page: 1, PaginationPolicy.MaxPageSize,
            new ClientTaskFilter(Archived: false, FromUtc: query.FromUtc, ToUtc: query.ToUtc), cancellationToken);
        bool hasTasks = nearest.Count > 0 || undated.Count > 0 || scheduled.Count > 0;
        if (!hasTasks) {
            // Completed tasks outside this week still count as client history.
            hasTasks = (await tasks.GetByClientAsync(
                userId, page: 1, limit: 1, new ClientTaskFilter(Archived: false), cancellationToken)).Count > 0;
        }

        DateTime utcNow = timeProvider.GetUtcNow().UtcDateTime;
        return Result.Success(new ClientTaskPlanModel(
            nearest.Count > 0 ? nearest[0].ToModel(utcNow) : null,
            hasTasks,
            undated.Select(task => task.ToModel(utcNow)).ToArray(),
            scheduled.Select(task => task.ToModel(utcNow)).ToArray()));
    }
}
