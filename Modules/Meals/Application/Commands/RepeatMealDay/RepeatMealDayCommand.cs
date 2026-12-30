using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;

public sealed record RepeatMealDayCommand(
    Guid? UserId,
    DateOnly SourceDate,
    DateOnly TargetDate,
    string TimeZoneId,
    IReadOnlyList<RepeatMealDayItem> Items,
    IReadOnlyList<RepeatMealDayVersion> TargetMeals)
    : ICommand<Result<RepeatedMealDayModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
