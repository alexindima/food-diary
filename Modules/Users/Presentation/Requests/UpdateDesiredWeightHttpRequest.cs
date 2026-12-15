using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Users.Presentation.Requests;

public sealed record UpdateDesiredWeightHttpRequest([property: JsonRequired] double? DesiredWeightKg);
