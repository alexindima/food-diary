using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.FeatureRollouts.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Commands.SetFeatureMode;

public sealed record SetFeatureModeCommand(Guid ActorUserId, string Key, string Mode)
    : ICommand<Result<AdminFeatureModel>>, IAtomicCommand;
