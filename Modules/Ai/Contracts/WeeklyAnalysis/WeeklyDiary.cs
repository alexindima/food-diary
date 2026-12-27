namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyDiary(string Locale, bool Limited, int LoggedDays, int ComparableDays,
    IReadOnlyList<WeeklyDay> Days, IReadOnlyList<WeeklyFact> Facts, IReadOnlyList<WeeklyMetric> Coverage);
