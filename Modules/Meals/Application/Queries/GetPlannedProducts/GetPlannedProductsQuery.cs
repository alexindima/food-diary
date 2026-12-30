using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Queries.GetPlannedProducts;

public sealed record GetPlannedProductsQuery(Guid? UserId, DateOnly Date, DateOnly? ToDate, int Limit)
    : IQuery<Result<IReadOnlyList<PlannedProductEntry>>>, IUserRequest;
