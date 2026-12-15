using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Exercises.Presentation.Requests;

public sealed record CreateExerciseEntryHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime Date,
    string ExerciseType,
    int DurationMinutes,
    double CaloriesBurned,
    string? Name,
    string? Notes);
