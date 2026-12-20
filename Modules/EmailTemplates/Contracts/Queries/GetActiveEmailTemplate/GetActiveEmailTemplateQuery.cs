using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetActiveEmailTemplate;

public sealed record GetActiveEmailTemplateQuery(string Key, string Locale) : IRequest<EmailTemplateContent?>;
