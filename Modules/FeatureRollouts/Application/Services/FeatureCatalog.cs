using System.Collections.Frozen;
using FoodDiary.Modules.FeatureRollouts.Application.Models;
using FoodDiary.Modules.FeatureRollouts.Contracts.Models;

namespace FoodDiary.Modules.FeatureRollouts.Application.Services;

public sealed class FeatureCatalog {
    public const int MaxFeatures = 1000;
    private readonly FrozenDictionary<string, FeatureDefinition> _definitions;

    public FeatureCatalog(IEnumerable<FeatureDefinition> definitions) {
        var entries = new Dictionary<string, FeatureDefinition>(StringComparer.Ordinal);
        foreach (FeatureDefinition feature in definitions) {
            if (entries.Count >= MaxFeatures) {
                throw new InvalidOperationException($"The feature registry exceeds {MaxFeatures} entries.");
            }
            if (feature.Key is not { Length: > 0 and <= 100 } || !char.IsAsciiLetterLower(feature.Key[0])
                || feature.Key.Any(c => !char.IsAsciiLetterLower(c) && !char.IsAsciiDigit(c) && c != '-')
                || string.IsNullOrWhiteSpace(feature.NameEn) || string.IsNullOrWhiteSpace(feature.NameRu)
                || string.IsNullOrWhiteSpace(feature.DescriptionEn) || string.IsNullOrWhiteSpace(feature.DescriptionRu)
                || !entries.TryAdd(feature.Key, feature)) {
                throw new InvalidOperationException($"Invalid or duplicate feature registration '{feature.Key}'.");
            }
        }

        _definitions = entries.ToFrozenDictionary(StringComparer.Ordinal);
        Keys = [.. entries.Keys.Order(StringComparer.Ordinal)];
    }

    public IReadOnlyList<string> Keys { get; }

    public FeatureDefinition? Find(string key) => _definitions.GetValueOrDefault(key);

    public IEnumerable<AdminFeatureModel> Resolve(IReadOnlyDictionary<string, string> modes) {
        foreach (string key in Keys) {
            string? mode = modes.GetValueOrDefault(key);
            yield return new AdminFeatureModel(_definitions[key], AdminFeatureModel.IsValidMode(mode) ? mode! : AdminFeatureModel.Off);
        }
    }
}
