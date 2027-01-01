using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTaskPlan;

public sealed record GetMyClientTaskPlanQuery(Guid? UserId, DateTime FromUtc, DateTime ToUtc, int Limit = 12)
    : IQuery<Result<ClientTaskPlanModel>>, IUserRequest;
