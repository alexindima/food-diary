using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealSelection;

public sealed record RepeatMealSelectionCommand(
    Guid? UserId,
    Guid MealId,
    DateTime TargetDate,
    string MealType,
    string ExpectedRevision,
    double Servings = 1,
    IReadOnlyList<RepeatMealSelectionItem>? Items = null,
    bool AllowDuplicate = false,
    string? TimeZoneId = null)
    : ICommand<Result<RepeatedMealDayModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
