using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;

public sealed record SetAttentionSignalStateCommand(
    Guid? UserId,
    Guid ClientUserId,
    string SignalId,
    string Action,
    DateTime? SnoozedUntilUtc)
    : ICommand<Result>, IAtomicCommand, IUserRequest;
