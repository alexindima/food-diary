using FoodDiary.Modules.AiPromptTemplates.Contracts.Models;
using FoodDiary.Mediator;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Commands.UpsertAiPrompt;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.UpsertAdminAiPrompt;

public sealed class UpsertAdminAiPromptCommandHandler(ISender administrationService)
    : ICommandHandler<UpsertAdminAiPromptCommand, Result<AdminAiPromptModel>> {
    public async Task<Result<AdminAiPromptModel>> Handle(
        UpsertAdminAiPromptCommand command,
        CancellationToken cancellationToken) {
        Result<AiPromptTemplateReadModel> templateResult = await administrationService.Send(
            new UpsertAiPromptCommand(command.Key, command.Locale, command.PromptText, command.IsActive, command.ExpectedRevision),
            cancellationToken);

        return templateResult.IsSuccess
            ? Result.Success(templateResult.Value.ToAdminModel())
            : Result.Failure<AdminAiPromptModel>(templateResult.Error);
    }
}
