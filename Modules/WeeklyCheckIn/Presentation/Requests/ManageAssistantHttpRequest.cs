using System.Text.Json.Serialization;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

public sealed record ManageAssistantHttpRequest([property: JsonRequired] long Revision, string Kind, Guid? Id, string? Text);
