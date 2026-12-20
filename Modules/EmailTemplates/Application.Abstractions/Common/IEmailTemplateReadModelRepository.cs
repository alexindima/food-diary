using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;

public interface IEmailTemplateReadModelRepository {
    Task<IReadOnlyList<EmailTemplateRevisionReadModel>> GetRevisionsAsync(string key, string locale, CancellationToken cancellationToken);
    Task<EmailTemplateContent?> GetExactActiveContentAsync(string key, string locale, CancellationToken cancellationToken);
    Task<IReadOnlyList<EmailTemplateReadModel>> GetAllReadModelsAsync(CancellationToken cancellationToken = default);
    async Task<IReadOnlyList<EmailTemplateReadModel>> GetPageReadModelsAsync(
        int page,
        int limit,
        CancellationToken cancellationToken = default) =>
        (await GetAllReadModelsAsync(cancellationToken)).Skip((page - 1) * limit).Take(limit).ToList();
}
