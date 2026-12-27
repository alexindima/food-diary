using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Common;
using FoodDiary.Modules.Fasting.Application.Mappings;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Commands.ReduceActiveFastingTarget;

public sealed class ReduceActiveFastingTargetCommandHandler(
    IFastingPlanWriteRepository fastingPlanRepository,
    IFastingOccurrenceWriteRepository fastingOccurrenceRepository,
    IFastingCheckInReadRepository checkInReader,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider dateTimeProvider)
    : ICommandHandler<ReduceActiveFastingTargetCommand, Result<FastingSessionModel>> {
    public async Task<Result<FastingSessionModel>> Handle(
        ReduceActiveFastingTargetCommand command,
        CancellationToken cancellationToken) {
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
        if (current.Id.Value != command.ExpectedSessionId || current.DurationRevision != command.ExpectedDurationRevision) {
            return Result.Failure<FastingSessionModel>(FastingErrors.SessionChanged);
        }

        FastingPlan? plan = current.Plan ?? await fastingPlanRepository.GetActiveAsync(userId, asTracking: true, cancellationToken);
        if (plan is null) {
            return Result.Failure<FastingSessionModel>(FastingErrors.NoActiveSession);
        }
        if (plan.Type != FastingPlanType.Extended) {
            return Result.Failure<FastingSessionModel>(
                Errors.Validation.Invalid(nameof(command.ReducedHours), "Only extended fasting target can be reduced."));
        }

        try {
            current.Reduce(command.ReducedHours);
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<FastingSessionModel>(
                Errors.Validation.Invalid(nameof(command.ReducedHours), "Reduced fasting hours are invalid."));
        } catch (InvalidOperationException) {
            return Result.Failure<FastingSessionModel>(FastingErrors.NoActiveSession);
        }

        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        if (current.TargetHours.HasValue && now >= current.StartedAtUtc.AddHours(current.TargetHours.Value)) {
            current.Complete(now);
            plan.Stop(now);
            await fastingPlanRepository.UpdateAsync(plan, cancellationToken);
        }

        await fastingOccurrenceRepository.UpdateAsync(current, cancellationToken);
        IReadOnlyList<FastingCheckIn> checkIns = await checkInReader.GetByOccurrenceIdsAsync([current.Id], cancellationToken);
        return Result.Success(current.ToModel(plan, checkIns));
    }
}
