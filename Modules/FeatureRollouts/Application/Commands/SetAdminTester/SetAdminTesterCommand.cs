using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Commands.SetAdminTester;

public sealed record SetAdminTesterCommand(Guid ActorUserId, Guid UserId, bool IsTester)
    : ICommand<Result<bool>>, IAtomicCommand;
