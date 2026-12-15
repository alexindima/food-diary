using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.DisconnectDietologist;

public record DisconnectDietologistCommand(
    Guid? UserId,
    Guid ClientUserId,
    Guid ExpectedInvitationId) : ICommand<Result>, IAtomicCommand, IUserRequest;
