namespace FoodDiary.Modules.Lessons.Presentation.Responses;

public sealed record LessonPageHttpResponse(
    IReadOnlyList<LessonSummaryHttpResponse> Items,
    int Page,
    int PageSize,
    int TotalCount,
    int TotalPages,
    int TotalLessonCount,
    int ReadLessonCount,
    IReadOnlyList<string> AvailableCategories) {
    public IReadOnlyList<LessonCategoryProgressHttpResponse> CategoryProgress { get; init; } = [];
    public LessonSummaryHttpResponse? NextLesson { get; init; }
}
