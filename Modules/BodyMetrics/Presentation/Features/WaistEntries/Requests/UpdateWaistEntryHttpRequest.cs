using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Requests;

public sealed record UpdateWaistEntryHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime Date,
    double CircumferenceCm);
