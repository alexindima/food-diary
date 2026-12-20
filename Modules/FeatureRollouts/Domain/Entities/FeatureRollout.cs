namespace FoodDiary.Modules.FeatureRollouts.Domain.Entities;

public sealed class FeatureRollout(string key, string mode) {
    public string Key { get; } = key;
    public string Mode { get; private set; } = mode;

    public void SetMode(string mode) => Mode = mode;
}
