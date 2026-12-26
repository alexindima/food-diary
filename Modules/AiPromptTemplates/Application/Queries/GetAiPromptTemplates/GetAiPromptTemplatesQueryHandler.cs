using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptTemplates;
using FoodDiary.Mediator;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Queries.GetAiPromptTemplates;

public sealed class GetAiPromptTemplatesQueryHandler(IAiPromptTemplateReadModelRepository promptRepository) : IRequestHandler<GetAiPromptTemplatesQuery, IReadOnlyList<AiPromptTemplateReadModel>> {
    public Task<IReadOnlyList<AiPromptTemplateReadModel>> Handle(GetAiPromptTemplatesQuery request, CancellationToken cancellationToken) {
        return promptRepository.GetPageReadModelsAsync(
            PaginationPolicy.NormalizePage(request.Page),
            PaginationPolicy.NormalizePageSize(request.Limit),
            cancellationToken);
    }
}
