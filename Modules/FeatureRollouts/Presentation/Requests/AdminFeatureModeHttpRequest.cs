using System.Text.Json.Serialization;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Requests;

public sealed record AdminFeatureModeHttpRequest([property: JsonRequired] string Mode);
