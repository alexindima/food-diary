using FoodDiary.Mediator;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;

namespace FoodDiary.Modules.AiPromptTemplates.Application.Queries.ResolveAiPrompt;

public sealed class ResolveAiPromptQueryHandler(IAiPromptProvider provider)
    : IRequestHandler<ResolveAiPromptQuery, string> {
    public Task<string> Handle(ResolveAiPromptQuery request, CancellationToken cancellationToken) =>
        provider.GetPromptAsync(request.Key, request.Language, cancellationToken);
}
