using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Common;
using FoodDiary.Modules.Fasting.Application.Mappings;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Commands.UpdateCurrentFastingCheckIn;

public sealed class UpdateCurrentFastingCheckInCommandHandler(
    IFastingOccurrenceWriteRepository fastingOccurrenceRepository,
    IFastingCheckInWriteRepository fastingCheckInRepository,
    IFastingCheckInReadRepository checkInReader,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider dateTimeProvider)
    : ICommandHandler<UpdateCurrentFastingCheckInCommand, Result<FastingSessionModel>> {
    public async Task<Result<FastingSessionModel>> Handle(
        UpdateCurrentFastingCheckInCommand command, CancellationToken cancellationToken) {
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

        // Check-ins are append-only for a given occurrence. A retry must still refer to its original position.
        IReadOnlyList<FastingCheckIn> previous = await checkInReader.GetByOccurrenceIdsAsync([current.Id], cancellationToken);
        if (previous.Count != command.ExpectedCheckInCount) {
            return Result.Failure<FastingSessionModel>(FastingErrors.SessionChanged);
        }

        FastingCheckIn checkIn;
        try {
            DateTime checkedInAtUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
            // CheckInAtUtc is the optimistic concurrency token. PostgreSQL stores microseconds.
            if (current.CheckInAtUtc is { } last && checkedInAtUtc < last.AddMicroseconds(1)) {
                checkedInAtUtc = last.AddMicroseconds(1);
            }
            checkIn = FastingCheckIn.Create(
                current.Id,
                userId,
                command.HungerLevel,
                command.EnergyLevel,
                command.MoodLevel,
                command.Symptoms,
                command.CheckInNotes,
                checkedInAtUtc);
            current.UpdateCheckIn(
                command.HungerLevel,
                command.EnergyLevel,
                command.MoodLevel,
                command.Symptoms,
                command.CheckInNotes,
                checkedInAtUtc);
        } catch (ArgumentOutOfRangeException ex) {
            return Result.Failure<FastingSessionModel>(Errors.Validation.Invalid("CheckIn", ex.Message));
        }

        await fastingCheckInRepository.AddAsync(checkIn, cancellationToken);
        await fastingOccurrenceRepository.UpdateAsync(current, cancellationToken);

        return Result.Success(current.ToModel(current.Plan, [.. previous, checkIn]));
    }
}
