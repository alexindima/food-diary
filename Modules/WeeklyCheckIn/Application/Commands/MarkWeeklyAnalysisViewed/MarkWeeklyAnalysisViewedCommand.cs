using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.MarkWeeklyAnalysisViewed;

public sealed record MarkWeeklyAnalysisViewedCommand(Guid? UserId, Guid ReportId) : ICommand<Result>, IUserRequest;
