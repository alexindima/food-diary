using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.UpsertAdminAiPrompt;

public record UpsertAdminAiPromptCommand(
    string Key,
    string Locale,
    string PromptText,
    bool IsActive,
    string? ExpectedRevision = null) : ICommand<Result<AdminAiPromptModel>>;
