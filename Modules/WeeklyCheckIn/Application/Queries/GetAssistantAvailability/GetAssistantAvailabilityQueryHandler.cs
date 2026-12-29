using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistantAvailability;

public sealed class GetAssistantAvailabilityQueryHandler(AssistantReader service)
    : IQueryHandler<GetAssistantAvailabilityQuery, Result<AssistantAvailability>> {
    public Task<Result<AssistantAvailability>> Handle(GetAssistantAvailabilityQuery request, CancellationToken cancellationToken) =>
        service.AvailabilityAsync(request.UserId, cancellationToken);
}
