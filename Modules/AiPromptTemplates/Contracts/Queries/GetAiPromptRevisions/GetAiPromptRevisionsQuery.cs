using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptRevisions;

public sealed record GetAiPromptRevisionsQuery(
    string Key,
    string Locale) : IRequest<IReadOnlyList<AiPromptRevisionReadModel>>;
