using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;

public sealed record GetWeeklyAnalysesQuery(Guid? UserId, DateOnly WeekStart, DateOnly? Before) : IQuery<Result<AnalysisHistory>>, IUserRequest;
