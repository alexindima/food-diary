using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ManageAssistant;

public sealed class ManageAssistantCommandHandler(AssistantService service)
    : IRequestHandler<ManageAssistantCommand, Result<AssistantState>> {
    public Task<Result<AssistantState>> Handle(ManageAssistantCommand request, CancellationToken cancellationToken) =>
        service.ManageAsync(request, cancellationToken);
}
