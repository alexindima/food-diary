using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;

public sealed record GetAttentionSignalsQuery(
    Guid? UserId,
    int InactivityDays = GetAttentionSignalsQuery.DefaultInactivityDays,
    double CalorieDeviationPercent = GetAttentionSignalsQuery.DefaultCalorieDeviationPercent,
    int SustainedDays = GetAttentionSignalsQuery.DefaultSustainedDays,
    double WeightChangePercent = GetAttentionSignalsQuery.DefaultWeightChangePercent,
    int LookbackDays = GetAttentionSignalsQuery.DefaultLookbackDays)
    : IQuery<Result<IReadOnlyList<AttentionSignalModel>>>, IUserRequest {
    public const int DefaultInactivityDays = 3;
    public const double DefaultCalorieDeviationPercent = 25;
    public const int DefaultSustainedDays = 3;
    public const double DefaultWeightChangePercent = 3;
    public const int DefaultLookbackDays = 14;
}
