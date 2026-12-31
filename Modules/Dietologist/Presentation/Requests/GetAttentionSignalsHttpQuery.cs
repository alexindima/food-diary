using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Dietologist.Presentation.Requests;

public sealed record GetAttentionSignalsHttpQuery(
    [OpenApiNumericRange(1, 30)] int InactivityDays = GetAttentionSignalsQuery.DefaultInactivityDays,
    [OpenApiNumericRange(5, 100)] double CalorieDeviationPercent = GetAttentionSignalsQuery.DefaultCalorieDeviationPercent,
    [OpenApiNumericRange(2, 14)] int SustainedDays = GetAttentionSignalsQuery.DefaultSustainedDays,
    [OpenApiNumericRange(0.5, 20)] double WeightChangePercent = GetAttentionSignalsQuery.DefaultWeightChangePercent,
    [OpenApiNumericRange(7, 90)] int LookbackDays = GetAttentionSignalsQuery.DefaultLookbackDays);
