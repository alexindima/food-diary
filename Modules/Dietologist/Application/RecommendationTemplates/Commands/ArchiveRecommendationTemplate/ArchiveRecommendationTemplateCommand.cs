using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.ArchiveRecommendationTemplate;

public sealed record ArchiveRecommendationTemplateCommand(
    Guid? UserId,
    Guid TemplateId) : ICommand<Result>, IUserRequest;
