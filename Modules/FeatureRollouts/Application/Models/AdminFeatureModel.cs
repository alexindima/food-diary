using FoodDiary.Modules.FeatureRollouts.Contracts.Models;

namespace FoodDiary.Modules.FeatureRollouts.Application.Models;

public sealed record AdminFeatureModel(FeatureDefinition Definition, string Mode) {
    public const string Off = "Off";
    public const string Testers = "Testers";
    public const string Everyone = "Everyone";

    public bool ReadyForRemoval => Definition.IsTemporary && Mode is Everyone;

    public bool IsEnabled(bool isTester) => Mode is Everyone || (Mode is Testers && isTester);

    public static bool IsValidMode(string? mode) => mode is Off or Testers or Everyone;
}
