namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record EnabledFeaturesHttpResponse(IReadOnlyList<string> EnabledFeatures);
