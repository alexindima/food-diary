using FoodDiary.Modules.Ai.Application.Abstractions.Prompts;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Ai.Contracts.Commands.UpsertAiPrompt;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Application.Commands.UpsertAiPrompt;

public sealed class UpsertAiPromptCommandHandler(IAiPromptTemplateWriteRepository repository) : IRequestHandler<UpsertAiPromptCommand, Result<AiPromptTemplateReadModel>> {
    public async Task<Result<AiPromptTemplateReadModel>> Handle(UpsertAiPromptCommand request, CancellationToken cancellationToken) {
        string key = request.Key.Trim().ToLowerInvariant();
        if (!LanguageCode.TryParse(request.Locale, out LanguageCode language)) {
            return Result.Failure<AiPromptTemplateReadModel>(
                Errors.Validation.Invalid(nameof(request.Locale), "Locale must be one of the supported codes."));
        }
        if (request.IsActive && AiPromptCatalog.Keys.Contains(key, StringComparer.Ordinal) && !AiPromptCatalog.IsValid(key, request.PromptText)) {
            return Result.Failure<AiPromptTemplateReadModel>(Errors.Validation.Invalid(nameof(request.PromptText),
                "Use supported variables and include {{userText}} for text parsing."));
        }
        string locale = language.Value;
        string promptText = request.PromptText;
        bool isActive = request.IsActive;
        AiPromptTemplate? existing = await repository.GetByKeyAsync(key, locale, cancellationToken);
        string? currentRevision = existing is null ? null : ToReadModel(existing).Revision;
        if (!string.Equals(request.ExpectedRevision, currentRevision, StringComparison.Ordinal)) {
            return Result.Failure<AiPromptTemplateReadModel>(new Error("Ai.PromptRevisionConflict",
                "This prompt has changed. Reload the current template before applying your changes.", ErrorKind.Conflict));
        }
        if (existing is null) {
            var created = AiPromptTemplate.Create(key, locale, promptText, isActive);
            await repository.AddAsync(created, cancellationToken);
            return Result.Success(ToReadModel(created));
        }

        existing.Update(promptText, isActive);
        await repository.UpdateAsync(existing, cancellationToken);
        return Result.Success(ToReadModel(existing));

    }
    private static AiPromptTemplateReadModel ToReadModel(AiPromptTemplate template) =>
        new(template.Id.Value, template.Key, template.Locale, template.PromptText, template.Version,
            template.IsActive, template.CreatedOnUtc, template.ModifiedOnUtc);

}
