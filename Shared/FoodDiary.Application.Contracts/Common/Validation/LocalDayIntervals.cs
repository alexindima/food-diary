using System.Linq.Expressions;

namespace FoodDiary.Application.Contracts.Common.Validation;

/// <summary>One to seven consecutive local dates with half-open UTC boundaries.</summary>
public sealed class LocalDayIntervals {
    private readonly DateTime[] _boundaries;

    public LocalDayIntervals(DateOnly firstDate, IReadOnlyList<DateTime> utcBoundaries) {
        ArgumentNullException.ThrowIfNull(utcBoundaries);
        if (utcBoundaries.Count is < 2 or > 8 || firstDate.DayNumber > DateOnly.MaxValue.DayNumber - (utcBoundaries.Count - 2)) {
            throw new ArgumentOutOfRangeException(nameof(utcBoundaries), "Supply boundaries for one to seven calendar dates.");
        }

        FirstDate = firstDate;
        _boundaries = [.. utcBoundaries];
        for (int index = 0; index < _boundaries.Length; index++) {
            DateTime boundary = _boundaries[index];
            // A skipped calendar date has equal boundaries. A repeated date may span two full days.
            if (boundary.Kind != DateTimeKind.Utc || (index > 0 &&
                (boundary < _boundaries[index - 1] || boundary - _boundaries[index - 1] > TimeSpan.FromDays(2)))) {
                throw new ArgumentException("Expected ordered UTC day boundaries.", nameof(utcBoundaries));
            }
        }
    }

    public DateOnly FirstDate { get; }
    public DateTime StartUtc => _boundaries[0];
    public DateTime EndExclusiveUtc => _boundaries[^1];
    public int Count => _boundaries.Length - 1;

    // Use after restricting the source to [StartUtc, EndExclusiveUtc). Capture the
    // bounds as parameters so a new date does not require a new query plan.
    public Expression<Func<T, DateOnly>> DayKey<T>(Expression<Func<T, DateTime>> timestamp) {
        ArgumentNullException.ThrowIfNull(timestamp);
        Expression key = Expression.Constant(DateOnly.MinValue);
        for (int index = Count - 1; index >= 0; index--) {
            DateTime end = _boundaries[index + 1];
            DateOnly date = FirstDate.AddDays(index);
            Expression<Func<DateTime>> endValue = () => end;
            Expression<Func<DateOnly>> dateValue = () => date;
            key = Expression.Condition(Expression.LessThan(timestamp.Body, endValue.Body), dateValue.Body, key);
        }

        return Expression.Lambda<Func<T, DateOnly>>(key, timestamp.Parameters);
    }
}
