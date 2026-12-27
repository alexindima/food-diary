using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Contracts.Commands.RenewWeeklyReportLease;

// Implemented by WeeklyCheckIn. Only the owner can authorize this attempt.
public sealed record RenewWeeklyReportLeaseCommand(Guid Owner, Guid ReportId, int Attempt,
    DateTime StartUtc, DateTime EndUtc, bool Trial, string DataVersion, WeeklyReportVersion Version, bool BeginTransfer) : IRequest<bool>, IIndependentlyCommittedRequest;
