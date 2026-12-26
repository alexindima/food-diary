using FoodDiary.Modules.Lessons.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using System.Globalization;
using FoodDiary.Domain.Primitives;

namespace FoodDiary.Modules.Lessons.Domain.Entities.Content;

public sealed class NutritionLesson : Entity<NutritionLessonId> {
    private const int TitleMaxLength = 256;
    private const int ContentMaxLength = 65536;
    private const int SummaryMaxLength = 512;
    private const int LocaleMaxLength = 10;

    public string Title { get; private set; } = string.Empty;
    public string Content { get; private set; } = string.Empty;
    public string? Summary { get; private set; }
    public string Locale { get; private set; } = string.Empty;
    public LessonCategory Category { get; private set; }
    public LessonDifficulty Difficulty { get; private set; }
    public int EstimatedReadMinutes { get; private set; }
    public int SortOrder { get; private set; }
    public bool IsPublished { get; private set; } = true;

    public void SetPublication(bool isPublished) {
        if (IsPublished == isPublished) { return; }
        IsPublished = isPublished;
        SetModified();
    }

    private NutritionLesson() {
    }

    public static NutritionLesson Create(
        string title,
        string content,
        string? summary,
        string locale,
        LessonCategory category,
        LessonDifficulty difficulty,
        int estimatedReadMinutes,
        int sortOrder = 0,
        NutritionLessonId? id = null) {
        if (id == NutritionLessonId.Empty) {
            throw new ArgumentOutOfRangeException(nameof(id));
        }

        ArgumentOutOfRangeException.ThrowIfEqual(category, default(LessonCategory));
        LessonsDomainGuard.Defined(difficulty, nameof(difficulty));
        EnsurePositiveReadMinutes(estimatedReadMinutes);
        ArgumentOutOfRangeException.ThrowIfNegative(sortOrder);
        var lesson = new NutritionLesson {
            Id = id ?? NutritionLessonId.New(),
            Title = NormalizeRequired(title, TitleMaxLength, nameof(title)),
            Content = NormalizeRequired(content, ContentMaxLength, nameof(content)),
            Summary = NormalizeOptional(summary, SummaryMaxLength),
            Locale = NormalizeRequired(locale, LocaleMaxLength, nameof(locale)).ToLowerInvariant(),
            Category = category,
            Difficulty = difficulty,
            EstimatedReadMinutes = estimatedReadMinutes,
            SortOrder = sortOrder,
        };
        lesson.SetCreated();
        return lesson;
    }

    public void Update(
        string title,
        string content,
        string? summary,
        string locale,
        LessonCategory category,
        LessonDifficulty difficulty,
        int estimatedReadMinutes,
        int sortOrder) {
        ArgumentOutOfRangeException.ThrowIfEqual(category, default(LessonCategory));
        LessonsDomainGuard.Defined(difficulty, nameof(difficulty));
        EnsurePositiveReadMinutes(estimatedReadMinutes);
        ArgumentOutOfRangeException.ThrowIfNegative(sortOrder);
        string newTitle = NormalizeRequired(title, TitleMaxLength, nameof(title));
        string newContent = NormalizeRequired(content, ContentMaxLength, nameof(content));
        string? newSummary = NormalizeOptional(summary, SummaryMaxLength);
        string newLocale = NormalizeRequired(locale, LocaleMaxLength, nameof(locale)).ToLowerInvariant();
        int newReadMinutes = estimatedReadMinutes;
        int newSortOrder = sortOrder;

        if (string.Equals(Title, newTitle, StringComparison.Ordinal) &&
            string.Equals(Content, newContent, StringComparison.Ordinal) &&
            string.Equals(Summary, newSummary, StringComparison.Ordinal) &&
            string.Equals(Locale, newLocale, StringComparison.Ordinal) &&
            Category == category &&
            Difficulty == difficulty &&
            EstimatedReadMinutes == newReadMinutes &&
            SortOrder == newSortOrder) {
            return;
        }

        Title = newTitle;
        Content = newContent;
        Summary = newSummary;
        Locale = newLocale;
        Category = category;
        Difficulty = difficulty;
        EstimatedReadMinutes = newReadMinutes;
        SortOrder = newSortOrder;
        SetModified();
    }

    private static string NormalizeRequired(string value, int maxLength, string paramName) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException($"{paramName} is required.", paramName);
        }

        string trimmed = value.Trim();
        return trimmed.Length > maxLength
            ? throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Must be at most {maxLength} characters."))
            : trimmed;
    }

    private static string? NormalizeOptional(string? value, int maxLength) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string trimmed = value.Trim();
        return trimmed.Length > maxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), string.Create(CultureInfo.InvariantCulture, $"Must be at most {maxLength} characters."))
            : trimmed;
    }

    private static void EnsurePositiveReadMinutes(int estimatedReadMinutes) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(estimatedReadMinutes);
    }
}
