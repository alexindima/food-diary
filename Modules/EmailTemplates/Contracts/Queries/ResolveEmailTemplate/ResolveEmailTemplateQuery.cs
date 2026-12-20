using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.EmailTemplates.Contracts.Queries.ResolveEmailTemplate;

public sealed record ResolveEmailTemplateQuery(string Key, string Locale) : IRequest<EmailTemplateContent?>;
