using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Requests;

public sealed record UpdateWeightEntryHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime Date,
    double WeightKg);
