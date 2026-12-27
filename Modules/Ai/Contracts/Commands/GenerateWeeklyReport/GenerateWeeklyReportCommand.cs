using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Contracts.Commands.GenerateWeeklyReport;

public sealed record GenerateWeeklyReportCommand(Guid Owner, Guid ReportId, int Attempt) : IRequest<WeeklyReportOutcome>, IIndependentlyCommittedRequest;
