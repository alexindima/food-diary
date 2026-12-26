using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.CreateRecommendationTemplate;

public sealed record CreateRecommendationTemplateCommand(
    Guid? UserId,
    string Name,
    string Text) : ICommand<Result<RecommendationTemplateModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
