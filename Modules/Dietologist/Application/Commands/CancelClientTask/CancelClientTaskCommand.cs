using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;

public sealed record CancelClientTaskCommand(
    Guid? UserId,
    Guid TaskId,
    DateTime? ExpectedStatusChangedAtUtc = null) : ICommand<Result<ClientTaskModel>>, IAtomicCommand, IUserRequest;
