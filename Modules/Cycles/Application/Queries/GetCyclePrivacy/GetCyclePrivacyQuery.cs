using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Cycles.Application.Queries.GetCyclePrivacy;

public sealed record GetCyclePrivacyQuery(Guid? UserId) : IQuery<Result<CyclePrivacyReadModel?>>, IUserRequest;
