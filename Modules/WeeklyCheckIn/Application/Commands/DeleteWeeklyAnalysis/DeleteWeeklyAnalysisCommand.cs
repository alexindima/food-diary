using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.DeleteWeeklyAnalysis;

public sealed record DeleteWeeklyAnalysisCommand(Guid? UserId, Guid ReportId) : ICommand<Result>, IUserRequest;
