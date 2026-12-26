namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record AdminLessonImportItemHttpRequest(
    string Title,
    string Content,
    string? Summary,
    string Locale,
    string Category,
    string Difficulty,
    int EstimatedReadMinutes,
    int SortOrder,
    string? CategoryLabel = null,
    string? CategoryIcon = null,
    string? CategoryColor = null,
    Guid? Id = null) {
    // Keep the public boolean contract, distinguishing an omitted field from an explicit value on import.
    public bool IsPublished {
        get => Publication ?? true;
        init => Publication = value;
    }

    internal bool? Publication { get; private init; }
}
