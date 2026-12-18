using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Queries.IsMealRecognitionReserved;

namespace FoodDiary.Modules.Meals.Application.Queries.IsMealRecognitionReserved;

public sealed class IsMealRecognitionReservedQueryHandler(IMealRecognitionOperationReader operations)
    : IRequestHandler<IsMealRecognitionReservedQuery, bool> {
    public Task<bool> Handle(IsMealRecognitionReservedQuery request, CancellationToken cancellationToken) =>
        operations.ExistsAsync(request.OperationId, cancellationToken);
}
