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

namespace FoodDiary.Modules.Fasting.Application.Commands.ExtendActiveFasting;

public sealed class ExtendActiveFastingCommandHandler(
    IFastingPlanWriteRepository fastingPlanRepository,
    IFastingOccurrenceWriteRepository fastingOccurrenceRepository,
    IFastingCheckInReadRepository checkInReader,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<ExtendActiveFastingCommand, Result<FastingSessionModel>> {
    public async Task<Result<FastingSessionModel>> Handle(
        ExtendActiveFastingCommand command, CancellationToken cancellationToken) {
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
                Errors.Validation.Invalid(nameof(command.AdditionalHours), "Only extended fasting can be extended."));
        }

        try {
            current.Extend(command.AdditionalHours);
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<FastingSessionModel>(
                Errors.Validation.Invalid(nameof(command.AdditionalHours), "Additional fasting hours are invalid."));
        } catch (InvalidOperationException) {
            return Result.Failure<FastingSessionModel>(FastingErrors.NoActiveSession);
        }

        await fastingOccurrenceRepository.UpdateAsync(current, cancellationToken);
        IReadOnlyList<FastingCheckIn> checkIns = await checkInReader.GetByOccurrenceIdsAsync([current.Id], cancellationToken);
        return Result.Success(current.ToModel(plan, checkIns));
    }
}
