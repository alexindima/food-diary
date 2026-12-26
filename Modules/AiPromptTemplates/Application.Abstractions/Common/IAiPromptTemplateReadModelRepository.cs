using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;

public interface IAiPromptTemplateReadModelRepository {
    Task<IReadOnlyList<AiPromptRevisionReadModel>> GetRevisionsAsync(string key, string locale, CancellationToken cancellationToken);
    Task<IReadOnlyList<AiPromptTemplateReadModel>> GetScenarioTemplatesAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<AiPromptTemplateReadModel>> GetPageReadModelsAsync(
        int page,
        int limit,
        CancellationToken cancellationToken = default);
}
