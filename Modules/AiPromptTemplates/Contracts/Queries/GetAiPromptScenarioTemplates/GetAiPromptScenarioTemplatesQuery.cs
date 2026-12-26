using FoodDiary.Mediator;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;

namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.GetAiPromptScenarioTemplates;

public sealed record GetAiPromptScenarioTemplatesQuery : IRequest<IReadOnlyList<AiPromptTemplateReadModel>>;
