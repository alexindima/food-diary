using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Contracts.Commands.PrepareWeeklyReport;

// Implemented by WeeklyCheckIn. Only the owner can authorize this attempt.
public sealed record PrepareWeeklyReportCommand(Guid Owner, Guid ReportId, int Attempt) : IRequest<WeeklyReportJob?>, IIndependentlyCommittedRequest;
