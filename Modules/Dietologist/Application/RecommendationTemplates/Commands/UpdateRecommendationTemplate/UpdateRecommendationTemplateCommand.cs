using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.UpdateRecommendationTemplate;

public sealed record UpdateRecommendationTemplateCommand(
    Guid? UserId,
    Guid TemplateId,
    string Name,
    string Text) : ICommand<Result<RecommendationTemplateModel>>, IUserRequest;
