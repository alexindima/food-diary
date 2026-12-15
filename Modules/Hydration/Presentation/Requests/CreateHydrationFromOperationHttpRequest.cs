using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Hydration.Presentation.Requests;

public sealed record CreateHydrationFromOperationHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime TimestampUtc,
    int AmountMl);
