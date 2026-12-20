namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record FeatureRolloutSnapshot(bool IsTester, IReadOnlyDictionary<string, string> Modes);
