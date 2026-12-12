using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Gamification.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Gamification.Contracts.Commands.UpdateAchievementDefinition;

public sealed record UpdateAchievementDefinitionCommand(
    Guid Id,
    AchievementDefinitionUpdateInput Input) : IRequest<Result<AchievementDefinitionAdminModel>>, IStagedCommand;
