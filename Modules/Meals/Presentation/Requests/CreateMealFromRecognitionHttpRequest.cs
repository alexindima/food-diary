using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record CreateMealFromRecognitionHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime OccurredAtUtc);
