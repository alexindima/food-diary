using System.Text.Json.Serialization;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

public sealed record AssistantMessageHttpRequest(Guid OperationId, [property: JsonRequired] long Revision, string Text, int OnceDiaryDays, Guid? ReportId);
