using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Exercises.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalorieTotals;

// Trusted owner read. The caller authorizes the inclusive range of calendar dates.
public sealed record ReadExerciseCalorieTotalsQuery(UserId UserId, DateTime DateFrom, DateTime DateTo)
    : IQuery<ExerciseCalorieTotals>;
