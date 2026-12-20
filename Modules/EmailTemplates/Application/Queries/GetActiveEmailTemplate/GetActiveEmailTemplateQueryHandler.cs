using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetActiveEmailTemplate;

namespace FoodDiary.Modules.EmailTemplates.Application.Queries.GetActiveEmailTemplate;

public sealed class GetActiveEmailTemplateQueryHandler(IEmailTemplateReadModelRepository repository)
    : IRequestHandler<GetActiveEmailTemplateQuery, EmailTemplateContent?> {
    public Task<EmailTemplateContent?> Handle(GetActiveEmailTemplateQuery request, CancellationToken cancellationToken) =>
        repository.GetExactActiveContentAsync(request.Key, request.Locale, cancellationToken);
}
