using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Lessons.Application.Abstractions.Models;

public sealed record LessonCategoryProgressReadModel(
    string Category,
    string Label,
    string Icon,
    string Color,
    int TotalCount,
    int ReadCount) {
    public static LessonCategoryProgressReadModel Create(
        LessonCategory category, string locale, string? label, string? icon, string? color, int total, int read) {
        string key = category.ToString();
        (string en, string ru, string defaultIcon, string defaultColor) = key switch {
            nameof(LessonCategory.NutritionBasics) => ("Nutrition Basics", "Основы питания", "restaurant", "blue"),
            nameof(LessonCategory.Macronutrients) => ("Macronutrients", "Макронутриенты", "nutrition", "teal"),
            nameof(LessonCategory.Micronutrients) => ("Micronutrients", "Микронутриенты", "eco", "purple"),
            nameof(LessonCategory.MealTiming) => ("Meal Timing", "Время приёмов пищи", "schedule", "orange"),
            nameof(LessonCategory.MindfulEating) => ("Mindful Eating", "Осознанное питание", "favorite", "pink"),
            nameof(LessonCategory.WeightManagement) => ("Weight Management", "Управление весом", "monitor_weight", "teal"),
            nameof(LessonCategory.Hydration) => ("Hydration", "Гидратация", "water_drop", "blue"),
            nameof(LessonCategory.FoodQuality) => ("Food Quality", "Качество продуктов", "verified", "green"),
            nameof(LessonCategory.CookingTips) => ("Cooking Tips", "Советы по готовке", "soup_kitchen", "orange"),
            _ => (key, key, "menu_book", "blue"),
        };

        return new LessonCategoryProgressReadModel(key, label ?? (string.Equals(locale, "ru", StringComparison.Ordinal) ? ru : en),
            icon ?? defaultIcon, color ?? defaultColor, total, read);
    }
}
