using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Settings;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Common;
using FoodDiary.Modules.Fasting.Application.Mappings;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Commands.PostponeCyclicDay;

public sealed class PostponeCyclicDayCommandHandler(
    IFastingPlanWriteRepository fastingPlanRepository,
    IFastingOccurrenceWriteRepository fastingOccurrenceRepository,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider dateTimeProvider,
    IUserLocalDayReader calendar)
    : ICommandHandler<PostponeCyclicDayCommand, Result<FastingSessionModel>> {
    public async Task<Result<FastingSessionModel>> Handle(
        PostponeCyclicDayCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await FastingCurrentUserResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return FastingCurrentUserResolver.ToSessionFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        FastingOccurrence? current = await fastingOccurrenceRepository.GetCurrentAsync(userId, asTracking: true, cancellationToken);
        if (current is null) {
            return Result.Failure<FastingSessionModel>(FastingErrors.NoActiveSession);
        }
        if (current.Id.Value != command.ExpectedSessionId) {
            return Result.Failure<FastingSessionModel>(FastingErrors.SessionChanged);
        }

        FastingPlan? plan = current.Plan ?? await fastingPlanRepository.GetActiveAsync(userId, asTracking: true, cancellationToken);
        if (plan is null) {
            return Result.Failure<FastingSessionModel>(FastingErrors.NoActiveSession);
        }
        if (!FastingCyclicTransitionPlanner.CanTransition(plan, current)) {
            return Result.Failure<FastingSessionModel>(FastingErrors.InvalidCyclicAction("Only an active cyclic period can be postponed."));
        }

        TimeZoneInfo zone = await calendar.GetTimeZoneAsync(userId, cancellationToken);
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        try {
            DateOnly tomorrow = LocalCalendar.DateAt(now, zone).AddDays(1);
            var nextDay = FastingCycleDay.FromDateTimeEncoding(tomorrow.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), "nextPhaseDateUtc");
            if (!FastingEndPolicy.TryCompleteAtTarget(current, now)) {
                current.Postpone(now, LocalCalendar.StartOfDayUtc(tomorrow, zone));
            }
            plan.ScheduleNextCyclicDay(nextDay);
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<FastingSessionModel>(FastingErrors.InvalidCyclicAction("The cyclic period can only be postponed to a later date."));
        } catch (InvalidOperationException) {
            return Result.Failure<FastingSessionModel>(FastingErrors.InvalidCyclicAction("The current cyclic period cannot be postponed."));
        }

        FastingOccurrence nextOccurrence = FastingCyclicTransitionPlanner.CreateAfterPostpone(plan, current, userId, now);

        await fastingOccurrenceRepository.UpdateAsync(current, cancellationToken);
        await fastingPlanRepository.UpdateAsync(plan, cancellationToken);
        await fastingOccurrenceRepository.AddAsync(nextOccurrence, cancellationToken);

        return Result.Success(nextOccurrence.ToModel(plan, checkIns: []));
    }
}
