using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;

public sealed class SendAssistantMessageCommandHandler(AssistantService service)
    : IRequestHandler<SendAssistantMessageCommand, Result<AssistantState>> {
    public Task<Result<AssistantState>> Handle(SendAssistantMessageCommand request, CancellationToken cancellationToken) =>
        service.SendAsync(request, cancellationToken);
}
