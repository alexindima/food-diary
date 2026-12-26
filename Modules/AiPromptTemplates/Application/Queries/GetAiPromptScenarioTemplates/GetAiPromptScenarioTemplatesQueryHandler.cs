using FoodDiary.Mediator;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptScenarioTemplates;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Queries.GetAiPromptScenarioTemplates;

public sealed class GetAiPromptScenarioTemplatesQueryHandler(IAiPromptTemplateReadModelRepository repository)
    : IRequestHandler<GetAiPromptScenarioTemplatesQuery, IReadOnlyList<AiPromptTemplateReadModel>> {
    public Task<IReadOnlyList<AiPromptTemplateReadModel>> Handle(GetAiPromptScenarioTemplatesQuery request, CancellationToken cancellationToken) =>
        repository.GetScenarioTemplatesAsync(cancellationToken);
}
