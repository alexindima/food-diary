namespace FoodDiary.Modules.FeatureRollouts.Presentation.Responses;

public sealed record EnabledFeaturesHttpResponse(IReadOnlyList<string> EnabledFeatures);
