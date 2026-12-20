using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Errors;

public static class FeatureErrors {
    public static Error UnknownFeature => new("Feature.NotFound", "Feature is not registered.", Kind: ErrorKind.NotFound);
}
