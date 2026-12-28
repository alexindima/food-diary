using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Common;
using FoodDiary.Modules.Fasting.Application.Mappings;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Commands.StartFasting;

public sealed class StartFastingCommandHandler(
    IFastingPlanWriteRepository fastingPlanRepository,
    IFastingOccurrenceWriteRepository fastingOccurrenceRepository,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider dateTimeProvider,
    IUserLocalDayReader calendar)
    : ICommandHandler<StartFastingCommand, Result<FastingSessionModel>> {
    public async Task<Result<FastingSessionModel>> Handle(
        StartFastingCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await FastingCurrentUserResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return FastingCurrentUserResolver.ToSessionFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        (bool hasActivePlan, DateTime? lastEndUtc) = await fastingPlanRepository.LockForStartAsync(userId, cancellationToken);
        if (hasActivePlan) {
            return Result.Failure<FastingSessionModel>(FastingErrors.AlreadyActive);
        }

        TimeZoneInfo zone = await calendar.GetTimeZoneAsync(userId, cancellationToken);
        DateTime nowUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        DateTime startedAtUtc = command.StartedAtUtc ?? nowUtc;
        if (startedAtUtc.Kind != DateTimeKind.Utc || startedAtUtc > nowUtc || startedAtUtc < nowUtc.AddHours(-48)) {
            return Result.Failure<FastingSessionModel>(FastingErrors.InvalidStartTime);
        }

        DateOnly startDate = LocalCalendar.DateAt(startedAtUtc, zone);
        if (startDate < LocalCalendar.DateAt(nowUtc, zone).AddDays(-1)) {
            return Result.Failure<FastingSessionModel>(FastingErrors.InvalidStartTime);
        }
        if (startedAtUtc < lastEndUtc) {
            return Result.Failure<FastingSessionModel>(FastingErrors.StartTimeOverlap);
        }

        Result<(FastingPlan Plan, FastingOccurrence Occurrence)> creation = FastingStartFactory.Create(command, userId, startedAtUtc, startDate);
        if (creation.IsFailure) {
            return Result.Failure<FastingSessionModel>(creation.Error);
        }

        (FastingPlan plan, FastingOccurrence occurrence) = creation.Value;
        if (startedAtUtc < nowUtc) {
            occurrence.AdvanceNotificationProgress(nowUtc);
        }

        await fastingPlanRepository.AddAsync(plan, cancellationToken);
        await fastingOccurrenceRepository.AddAsync(occurrence, cancellationToken);

        return Result.Success(occurrence.ToModel(plan, checkIns: []));
    }
}
