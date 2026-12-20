using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetEmailTemplates;

public sealed record GetEmailTemplatePageQuery(int Page, int Limit) : IRequest<IReadOnlyList<EmailTemplateReadModel>>;
