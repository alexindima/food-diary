using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistantAvailability;

public sealed record GetAssistantAvailabilityQuery(Guid? UserId)
    : IQuery<Result<AssistantAvailability>>, IUserRequest;
