using FoodDiary.Modules.EmailTemplates.Domain.Entities;

namespace FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;

public interface IEmailTemplateReadRepository {
    Task<IReadOnlyList<EmailTemplate>> GetAllAsync(CancellationToken cancellationToken = default);

    Task<EmailTemplate?> GetByKeyAsync(
        string key,
        string locale,
        CancellationToken cancellationToken = default);
}
