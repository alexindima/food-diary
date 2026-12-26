using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.AiPromptTemplates.Domain.Entities;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;

public interface IAiPromptTemplateWriteRepository : IWriteCapability {
    Task<AiPromptTemplate?> GetByKeyAsync(
        string key,
        string locale,
        CancellationToken cancellationToken = default);

    Task<AiPromptTemplate> AddAsync(AiPromptTemplate template, CancellationToken cancellationToken = default);

    Task UpdateAsync(AiPromptTemplate template, CancellationToken cancellationToken = default);
}
