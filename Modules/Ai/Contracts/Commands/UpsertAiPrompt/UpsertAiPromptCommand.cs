using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Contracts.Commands.UpsertAiPrompt;

public sealed record UpsertAiPromptCommand(
    string Key,
    string Locale,
    string PromptText,
    bool IsActive,
    string? ExpectedRevision = null) : IRequest<Result<AiPromptTemplateReadModel>>, IStagedCommand;
