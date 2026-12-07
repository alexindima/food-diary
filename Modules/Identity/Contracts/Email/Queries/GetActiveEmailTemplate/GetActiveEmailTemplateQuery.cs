using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;

namespace FoodDiary.Modules.Identity.Contracts.Email.Queries.GetActiveEmailTemplate;

public sealed record GetActiveEmailTemplateQuery(string Key, string Locale) : IRequest<EmailTemplateContent?>;
