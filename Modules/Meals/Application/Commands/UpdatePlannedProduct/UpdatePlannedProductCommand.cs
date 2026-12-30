using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedProduct;

public sealed record UpdatePlannedProductCommand(Guid? UserId, Guid MealId, string ExpectedRevision, double Amount)
    : ICommand<Result<PlannedProductEntry>>, IUserRequest, ISerializableAtomicCommand;
