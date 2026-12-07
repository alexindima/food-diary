using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Application.Abstractions.Admin.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Email.Queries.GetActiveEmailTemplate;

namespace FoodDiary.Modules.Identity.Application.Email.Queries.GetActiveEmailTemplate;

public sealed class GetActiveEmailTemplateQueryHandler(IEmailTemplateReadModelRepository repository)
    : IRequestHandler<GetActiveEmailTemplateQuery, EmailTemplateContent?> {
    public Task<EmailTemplateContent?> Handle(GetActiveEmailTemplateQuery request, CancellationToken cancellationToken) =>
        repository.GetExactActiveContentAsync(request.Key, request.Locale, cancellationToken);
}
