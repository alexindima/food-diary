using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;

namespace FoodDiary.Modules.Fasting.Application.Commands.PostponeCyclicDay;

public sealed record PostponeCyclicDayCommand(Guid? UserId, Guid ExpectedSessionId) : ICommand<Result<FastingSessionModel>>;
