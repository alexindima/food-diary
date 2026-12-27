using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.Queries.GetWeeklyReportVersion;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Queries.GetWeeklyReportVersion;

public sealed class GetWeeklyReportVersionQueryHandler(WeeklyPromptResolver prompts)
    : IRequestHandler<GetWeeklyReportVersionQuery, WeeklyReportVersion> {
    public Task<WeeklyReportVersion> Handle(GetWeeklyReportVersionQuery request, CancellationToken cancellationToken) =>
        prompts.CurrentAsync(cancellationToken);
}
