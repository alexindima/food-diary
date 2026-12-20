using System.Text.Json.Serialization;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Requests;

public sealed record AdminTesterHttpRequest([property: JsonRequired] bool IsTester);
