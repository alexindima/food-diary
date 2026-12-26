using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptRevisions;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Queries.GetAiPromptRevisions;

public sealed class GetAiPromptRevisionsQueryHandler(IAiPromptTemplateReadModelRepository promptRepository) : IRequestHandler<GetAiPromptRevisionsQuery, IReadOnlyList<AiPromptRevisionReadModel>> {
    public Task<IReadOnlyList<AiPromptRevisionReadModel>> Handle(GetAiPromptRevisionsQuery request, CancellationToken cancellationToken) =>
        promptRepository.GetRevisionsAsync(request.Key, request.Locale, cancellationToken);
}
