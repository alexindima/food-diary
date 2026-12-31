using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record GetMyClientTasksHttpQuery(
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPage, PresentationQueryLimits.MaximumPage)] int Page = 1,
    [OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumPageSize)] int Limit = 20,
    Guid? TaskId = null,
    Guid? RecommendationId = null,
    bool? Archived = null,
    DateTimeOffset? FromUtc = null,
    DateTimeOffset? ToUtc = null,
    bool UndatedOnly = false,
    bool OpenOnly = false,
    DateOnly? DiaryDate = null);
