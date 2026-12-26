using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Lessons.Domain.Entities.Content;

/// <summary>Optional localized presentation of a category shared by lessons in one locale.</summary>
public sealed class LessonCategoryDefinition(LessonCategory category, string locale) {
    public LessonCategory Category { get; } = category;
    public string Locale { get; } = locale;
    public string? Label { get; private set; }
    public string? Icon { get; private set; }
    public string? Color { get; private set; }

    public void Apply(string? label, string? icon, string? color) {
        Label = label ?? Label;
        Icon = icon ?? Icon;
        Color = color ?? Color;
    }
}
