using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;

public sealed record ChangeClientTaskStatusCommand(
    Guid? UserId,
    Guid TaskId,
    string Status,
    Guid? MealId = null,
    DateTime? ExpectedStatusChangedAtUtc = null) : ICommand<Result<ClientTaskModel>>, ISerializableAtomicCommand, IUserRequest;
