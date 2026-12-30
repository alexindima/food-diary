using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.UndoRepeatedMealDay;

public sealed record UndoRepeatedMealDayCommand(Guid? UserId, string UndoToken) : ICommand<Result<int>>, IUserRequest, IAtomicCommand;
