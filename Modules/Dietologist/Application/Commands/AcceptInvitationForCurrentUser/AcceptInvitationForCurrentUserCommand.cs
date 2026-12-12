using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitationForCurrentUser;

public sealed record AcceptInvitationForCurrentUserCommand(Guid? UserId, Guid InvitationId) : ICommand<Result>, IAtomicCommand, IUserRequest;
