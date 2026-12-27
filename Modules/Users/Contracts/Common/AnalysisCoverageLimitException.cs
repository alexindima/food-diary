namespace FoodDiary.Modules.Users.Contracts.Common;

public sealed class AnalysisCoverageLimitException()
    : InvalidOperationException("Too many analysis access changes in the requested interval.");
