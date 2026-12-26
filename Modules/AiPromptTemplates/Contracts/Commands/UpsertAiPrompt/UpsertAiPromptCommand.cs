using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.AiPromptTemplates.Contracts.Commands.UpsertAiPrompt;

public sealed record UpsertAiPromptCommand(
    string Key,
    string Locale,
    string PromptText,
    bool IsActive,
    string? ExpectedRevision = null) : IRequest<Result<AiPromptTemplateReadModel>>, IStagedCommand;
