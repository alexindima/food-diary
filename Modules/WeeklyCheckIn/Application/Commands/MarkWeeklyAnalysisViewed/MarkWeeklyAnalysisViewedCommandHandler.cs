using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.MarkWeeklyAnalysisViewed;

public sealed class MarkWeeklyAnalysisViewedCommandHandler(IWeeklyAnalysisStore store, IUserAnalysisAccess access,
    ICurrentUserAccessService users, TimeProvider clock) : ICommandHandler<MarkWeeklyAnalysisViewedCommand, Result> {
    public async Task<Result> Handle(MarkWeeklyAnalysisViewedCommand command, CancellationToken cancellationToken) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(command.UserId, users, cancellationToken);
        if (user.IsFailure) {
            return Result.Failure(user.Error);
        }
        return await store.ExecuteAsync(async token => {
            // Serialize the first view with notification publication and any concurrent views.
            _ = await access.LockAsync(user.Value, token);
            WeeklyNutritionAnalysis? row = await store.FindAsync(user.Value, command.ReportId, token);
            return row?.MarkViewed(clock.GetUtcNow().UtcDateTime) == true ? Result.Success() : Result.Failure(AnalysisSummary.Missing);
        }, cancellationToken);
    }
}
