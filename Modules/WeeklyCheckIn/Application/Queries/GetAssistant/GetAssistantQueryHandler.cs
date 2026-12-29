using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistant;

public sealed class GetAssistantQueryHandler(AssistantReader service)
    : IQueryHandler<GetAssistantQuery, Result<AssistantState>> {
    public Task<Result<AssistantState>> Handle(GetAssistantQuery request, CancellationToken cancellationToken) =>
        service.ReadAsync(request.UserId, cancellationToken);
}
