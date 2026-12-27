using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Contracts.Queries.GetWeeklyReportVersion;

public sealed record GetWeeklyReportVersionQuery : IRequest<WeeklyReportVersion>;
