using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Wearables.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;

namespace FoodDiary.Modules.Wearables.Domain.Entities;

public sealed class WearableSyncEntry : AggregateRoot<WearableSyncEntryId> {
    public UserId UserId { get; private set; }
    public WearableProvider Provider { get; private set; }
    public int SourceRevision { get; private set; }
    public WearableDataType DataType { get; private set; }
    public DateTime Date { get; private set; }
    public double Value { get; private set; }

    private WearableSyncEntry() {
    }

    public static WearableSyncEntry CreateWithReading(
        WearableConnection connection, WearableSyncDay day, WearableReading reading) {
        ArgumentNullException.ThrowIfNull(connection);
        ArgumentNullException.ThrowIfNull(day);
        ArgumentNullException.ThrowIfNull(reading);
        WearableSyncEntry entry = Create(connection.UserId, connection.Provider, reading.DataType, day.Value, reading.Value);
        entry.SourceRevision = connection.SourceRevision;
        return entry;
    }

    public void UpdateReading(WearableReading reading) {
        ArgumentNullException.ThrowIfNull(reading);
        if (reading.DataType != DataType) {
            throw new ArgumentException("Reading type must match the entry.", nameof(reading));
        }
        UpdateValue(reading.Value);
    }

    public static WearableSyncEntry Create(
        UserId userId,
        WearableProvider provider,
        WearableDataType dataType,
        DateTime date,
        double value) {
        EnsureUserId(userId);
        DomainGuard.Defined(provider, nameof(provider));
        DomainGuard.Defined(dataType, nameof(dataType));

        var entry = new WearableSyncEntry {
            Id = WearableSyncEntryId.New(),
            UserId = userId,
            Provider = provider,
            DataType = dataType,
            Date = NormalizeUtcDate(date),
            Value = DomainGuard.NonNegativeFinite(value, nameof(value)),
        };
        entry.SetCreated();
        return entry;
    }

    public void UpdateValue(double value) {
        DomainGuard.NonNegativeFinite(value, nameof(value));
        if (Math.Abs(Value - value) <= 0.000001) {
            return;
        }

        Value = value;
        SetModified();
    }

    private static void EnsureUserId(UserId userId) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId is required.", nameof(userId));
        }
    }

    private static DateTime NormalizeUtcDate(DateTime value) {
        DateTime utcValue = value.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(value, DateTimeKind.Utc)
            : value.ToUniversalTime();
        return DateTime.SpecifyKind(utcValue.Date, DateTimeKind.Utc);
    }
}
