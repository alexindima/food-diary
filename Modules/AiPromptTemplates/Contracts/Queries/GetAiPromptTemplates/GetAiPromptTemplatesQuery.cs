using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptTemplates;

public sealed record GetAiPromptTemplatesQuery(int Page, int Limit) : IRequest<IReadOnlyList<AiPromptTemplateReadModel>>;
