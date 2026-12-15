using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWeight;

public record UpdateDesiredWeightCommand(
    Guid? UserId,
    double? DesiredWeightKg,
    string ExpectedRevision
) : ICommand<Result<UserDesiredWeightModel>>, IAtomicCommand, IUserRequest;
