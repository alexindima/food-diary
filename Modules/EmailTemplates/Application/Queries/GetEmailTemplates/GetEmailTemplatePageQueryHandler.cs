using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetEmailTemplates;

namespace FoodDiary.Modules.EmailTemplates.Application.Queries.GetEmailTemplates;

public sealed class GetEmailTemplatePageQueryHandler(IEmailTemplateReadModelRepository repository)
    : IRequestHandler<GetEmailTemplatePageQuery, IReadOnlyList<EmailTemplateReadModel>> {
    public Task<IReadOnlyList<EmailTemplateReadModel>> Handle(
        GetEmailTemplatePageQuery request,
        CancellationToken cancellationToken) =>
        repository.GetPageReadModelsAsync(
            PaginationPolicy.NormalizePage(request.Page),
            PaginationPolicy.NormalizePageSize(request.Limit),
            cancellationToken);
}
