using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.CreatePlannedProduct;

public sealed record CreatePlannedProductCommand(
    Guid? UserId, Guid PlanProductId, Guid ProductId, DateOnly Date, double Amount,
    string ExpectedUnit, int ExpectedMeasurementRevision)
    : ICommand<Result<PlannedProductEntry>>, IUserRequest, ISerializableAtomicCommand;
