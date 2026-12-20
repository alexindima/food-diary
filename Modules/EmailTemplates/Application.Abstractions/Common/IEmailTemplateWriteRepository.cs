using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.EmailTemplates.Domain.Entities;

namespace FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;

public interface IEmailTemplateWriteRepository : IWriteCapability {
    Task<EmailTemplate?> GetByKeyAsync(
        string key,
        string locale,
        CancellationToken cancellationToken = default);

    Task<EmailTemplate> UpsertAsync(
        string key,
        string locale,
        string subject,
        string htmlBody,
        string textBody,
        bool isActive,
        CancellationToken cancellationToken = default);
}
