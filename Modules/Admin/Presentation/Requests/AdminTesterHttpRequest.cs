using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record AdminTesterHttpRequest([property: JsonRequired] bool IsTester);
