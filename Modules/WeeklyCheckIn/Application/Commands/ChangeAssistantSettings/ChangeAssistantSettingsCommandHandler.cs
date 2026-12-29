using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ChangeAssistantSettings;

public sealed class ChangeAssistantSettingsCommandHandler(AssistantService service)
    : IRequestHandler<ChangeAssistantSettingsCommand, Result<AssistantState>> {
    public Task<Result<AssistantState>> Handle(ChangeAssistantSettingsCommand request, CancellationToken cancellationToken) =>
        service.ConfigureAsync(request, cancellationToken);
}
