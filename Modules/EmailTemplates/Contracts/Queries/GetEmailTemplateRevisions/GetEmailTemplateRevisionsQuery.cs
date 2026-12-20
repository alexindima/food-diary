using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetEmailTemplateRevisions;

public sealed record GetEmailTemplateRevisionsQuery(
    string Key,
    string Locale) : IRequest<IReadOnlyList<EmailTemplateRevisionReadModel>>;
