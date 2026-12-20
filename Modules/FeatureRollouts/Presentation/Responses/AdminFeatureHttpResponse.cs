namespace FoodDiary.Modules.FeatureRollouts.Presentation.Responses;

public sealed record AdminFeatureHttpResponse(
    string Key, string NameEn, string NameRu, string DescriptionEn, string DescriptionRu, string Mode, bool ReadyForRemoval);
