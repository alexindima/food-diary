using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Gamification.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Gamification.Contracts.Commands.CreateAchievementDefinition;

public sealed record CreateAchievementDefinitionCommand(
    AchievementDefinitionCreateInput Input) : IRequest<Result<AchievementDefinitionAdminModel>>, IIndependentlyCommittedRequest;
