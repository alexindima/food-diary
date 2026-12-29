using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistant;

public sealed record GetAssistantQuery(Guid? UserId)
    : IQuery<Result<AssistantState>>, IUserRequest;
