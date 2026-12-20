using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record AdminFeatureModeHttpRequest([property: JsonRequired] string Mode);
