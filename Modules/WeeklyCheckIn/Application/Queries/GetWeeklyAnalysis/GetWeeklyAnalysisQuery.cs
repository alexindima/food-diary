using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;

public sealed record GetWeeklyAnalysisQuery(Guid? UserId, Guid ReportId) : IQuery<Result<AnalysisReport>>, IUserRequest;
