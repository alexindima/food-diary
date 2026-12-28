using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;

namespace FoodDiary.Modules.Fasting.Application.Commands.StartFasting;

public record StartFastingCommand(
    Guid? UserId,
    string? Protocol,
    string? PlanType,
    int? PlannedDurationHours,
    int? CyclicFastDays,
    int? CyclicEatDays,
    int? CyclicEatDayFastHours,
    int? CyclicEatDayEatingWindowHours,
    string? Notes,
    DateTime? StartedAtUtc = null) : ICommand<Result<FastingSessionModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
