namespace FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Models;

public sealed record FeatureRolloutSnapshot(bool IsTester, IReadOnlyDictionary<string, string> Modes);
