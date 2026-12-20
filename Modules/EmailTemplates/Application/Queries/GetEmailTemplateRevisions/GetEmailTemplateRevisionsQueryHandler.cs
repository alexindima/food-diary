using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetEmailTemplateRevisions;

namespace FoodDiary.Modules.EmailTemplates.Application.Queries.GetEmailTemplateRevisions;

public sealed class GetEmailTemplateRevisionsQueryHandler(IEmailTemplateReadModelRepository repository) : IRequestHandler<GetEmailTemplateRevisionsQuery, IReadOnlyList<EmailTemplateRevisionReadModel>> {
    public Task<IReadOnlyList<EmailTemplateRevisionReadModel>> Handle(GetEmailTemplateRevisionsQuery request, CancellationToken cancellationToken) {
        string key = request.Key;
        string locale = request.Locale;
        return repository.GetRevisionsAsync(key, locale, cancellationToken);
    }

}
