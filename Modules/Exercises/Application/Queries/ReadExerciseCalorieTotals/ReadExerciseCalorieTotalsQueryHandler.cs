using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Exercises.Application.Abstractions.Common;
using FoodDiary.Modules.Exercises.Contracts.Models;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalorieTotals;

namespace FoodDiary.Modules.Exercises.Application.Queries.ReadExerciseCalorieTotals;

public sealed class ReadExerciseCalorieTotalsQueryHandler(IExerciseEntryReadRepository repository)
    : IQueryHandler<ReadExerciseCalorieTotalsQuery, ExerciseCalorieTotals> {
    public async Task<ExerciseCalorieTotals> Handle(ReadExerciseCalorieTotalsQuery request, CancellationToken cancellationToken) {
        (double day, double period) = await repository.GetCalorieTotalsAsync(
            request.UserId, request.DateFrom, request.DateTo, cancellationToken);
        return new ExerciseCalorieTotals(day, period);
    }
}
