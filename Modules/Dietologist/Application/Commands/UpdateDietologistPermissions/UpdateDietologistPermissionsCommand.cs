using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Models;

namespace FoodDiary.Modules.Dietologist.Application.Commands.UpdateDietologistPermissions;

public record UpdateDietologistPermissionsCommand(
    Guid? UserId,
    DietologistPermissionsInput Permissions,
    Guid ExpectedInvitationId,
    DietologistPermissionsInput ExpectedPermissions) : ICommand<Result>, IAtomicCommand, IUserRequest;
