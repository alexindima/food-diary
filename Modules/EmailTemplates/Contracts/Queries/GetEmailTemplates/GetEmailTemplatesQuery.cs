using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetEmailTemplates;

public sealed record GetEmailTemplatesQuery : IRequest<IReadOnlyList<EmailTemplateReadModel>>;
