using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.GetEmailTemplates;

namespace FoodDiary.Modules.EmailTemplates.Application.Queries.GetEmailTemplates;

public sealed class GetEmailTemplatesQueryHandler(IEmailTemplateReadModelRepository repository) : IRequestHandler<GetEmailTemplatesQuery, IReadOnlyList<EmailTemplateReadModel>> {
    public Task<IReadOnlyList<EmailTemplateReadModel>> Handle(GetEmailTemplatesQuery request, CancellationToken cancellationToken) {
        return repository.GetAllReadModelsAsync(cancellationToken);
    }

}
