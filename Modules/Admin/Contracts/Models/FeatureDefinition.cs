namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record FeatureDefinition(
    string Key, string NameEn, string NameRu, string DescriptionEn, string DescriptionRu, bool IsTemporary = true);
