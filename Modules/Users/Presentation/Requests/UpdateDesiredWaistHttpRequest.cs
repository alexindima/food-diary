using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Users.Presentation.Requests;

public sealed record UpdateDesiredWaistHttpRequest([property: JsonRequired] double? DesiredWaistCm);
