namespace FoodDiary.Modules.Lessons.Domain.Contracts.Enums;

/// <summary>Stable catalogue key. The original keys retain their stored spelling and display order.</summary>
public readonly record struct LessonCategory : IComparable<LessonCategory> {
    public const int MaximumLength = 64;
    private readonly string? _key;

    private LessonCategory(string key) => _key = key;

    public static LessonCategory NutritionBasics { get; } = new(nameof(NutritionBasics));
    public static LessonCategory Macronutrients { get; } = new(nameof(Macronutrients));
    public static LessonCategory Micronutrients { get; } = new(nameof(Micronutrients));
    public static LessonCategory MealTiming { get; } = new(nameof(MealTiming));
    public static LessonCategory MindfulEating { get; } = new(nameof(MindfulEating));
    public static LessonCategory WeightManagement { get; } = new(nameof(WeightManagement));
    public static LessonCategory Hydration { get; } = new(nameof(Hydration));
    public static LessonCategory FoodQuality { get; } = new(nameof(FoodQuality));
    public static LessonCategory CookingTips { get; } = new(nameof(CookingTips));

    private static readonly LessonCategory[] BuiltIn = [
        NutritionBasics, Macronutrients, Micronutrients, MealTiming, MindfulEating,
        WeightManagement, Hydration, FoodQuality, CookingTips,
    ];

    public static bool TryParse(string? value, out LessonCategory category) {
        category = default;
        string? key = value?.Trim();
        if (key is not { Length: > 0 and <= MaximumLength } || !char.IsLetter(key[0]) ||
            key.Any(c => !char.IsLetterOrDigit(c) && c is not (' ' or '-' or '_' or '.'))) {
            return false;
        }

        foreach (LessonCategory existing in BuiltIn) {
            if (string.Equals(existing._key, key, StringComparison.OrdinalIgnoreCase)) {
                category = existing;
                return true;
            }
        }

        category = new LessonCategory(key.ToLowerInvariant());
        return true;
    }

    public static LessonCategory Parse(string value) => TryParse(value, out LessonCategory category)
        ? category
        : throw new ArgumentException("Invalid lesson category.", nameof(value));

    public int CompareTo(LessonCategory other) {
        int left = Array.IndexOf(BuiltIn, this);
        int right = Array.IndexOf(BuiltIn, other);
        return left == right
            ? string.CompareOrdinal(_key, other._key)
            : (left < 0 ? BuiltIn.Length : left).CompareTo(right < 0 ? BuiltIn.Length : right);
    }

    public static bool operator <(LessonCategory left, LessonCategory right) => left.CompareTo(right) < 0;
    public static bool operator >(LessonCategory left, LessonCategory right) => left.CompareTo(right) > 0;
    public static bool operator <=(LessonCategory left, LessonCategory right) => left.CompareTo(right) <= 0;
    public static bool operator >=(LessonCategory left, LessonCategory right) => left.CompareTo(right) >= 0;

    public override string ToString() => _key ?? string.Empty;
}
