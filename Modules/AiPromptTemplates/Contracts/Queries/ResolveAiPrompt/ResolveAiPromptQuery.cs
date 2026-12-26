using FoodDiary.Mediator;

namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;

public sealed record ResolveAiPromptQuery(string Key, string? Language) : IRequest<string>;
