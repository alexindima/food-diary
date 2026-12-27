using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Contracts.Queries.WasWeeklyReportReleased;

public sealed record WasWeeklyReportReleasedQuery(Guid Owner, Guid ReportId, int Attempt) : IRequest<bool>;
