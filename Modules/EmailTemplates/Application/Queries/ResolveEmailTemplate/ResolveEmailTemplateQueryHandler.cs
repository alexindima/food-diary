using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.ResolveEmailTemplate;

namespace FoodDiary.Modules.EmailTemplates.Application.Queries.ResolveEmailTemplate;

public sealed class ResolveEmailTemplateQueryHandler(IEmailTemplateProvider provider)
    : IRequestHandler<ResolveEmailTemplateQuery, EmailTemplateContent?> {
    public Task<EmailTemplateContent?> Handle(ResolveEmailTemplateQuery request, CancellationToken cancellationToken) =>
        provider.GetActiveTemplateAsync(request.Key, request.Locale, cancellationToken);
}
