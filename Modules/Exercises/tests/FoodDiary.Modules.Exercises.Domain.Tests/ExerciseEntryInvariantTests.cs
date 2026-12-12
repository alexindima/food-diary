using FoodDiary.Modules.Exercises.Domain.Enums;
using FoodDiary.Modules.Exercises.Domain.Entities.Tracking;
using FoodDiary.Modules.Exercises.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Exercises.Domain.Tests;

[ExcludeFromCodeCoverage]
public class ExerciseEntryInvariantTests {
    [Fact]
    public void Create_WithEmptyUserId_Throws() {
        Assert.Throws<ArgumentException>(() =>
            ExerciseEntry.Create(UserId.Empty, DateTime.UtcNow, ExerciseType.Running, 30, 200));
    }

    [Fact]
    public void Create_WithUndefinedExerciseType_Throws() {
        Assert.Throws<ArgumentOutOfRangeException>("exerciseType", () =>
            ExerciseEntry.Create(UserId.New(), DateTime.UtcNow, (ExerciseType)999, 30, 200));
    }

    [Fact]
    public void CreateWithValues_AcceptsInclusiveLimitsAfterTrimming() {
        var userId = UserId.New();
        var day = ExerciseDay.FromDateTimeEncoding(new DateTime(2026, 3, 15));
        string name = new('n', 256);
        string notes = new('x', 500);

        var entry = ExerciseEntry.CreateWithValues(
            userId, day, ExerciseType.Running, ExerciseDuration.FromMinutes(1440),
            BurnedEnergy.FromKilocalories(10000), $" {name} ", $" {notes} ");

        Assert.Multiple(
            () => Assert.Equal(userId, entry.UserId),
            () => Assert.Equal(day.ToUtcDateTime(), entry.Date),
            () => Assert.Equal(1440, entry.DurationMinutes),
            () => Assert.Equal(10000, entry.CaloriesBurned),
            () => Assert.Equal(name, entry.Name),
            () => Assert.Equal(notes, entry.Notes),
            () => Assert.Equal(DateTimeKind.Utc, entry.CreatedOnUtc.Kind),
            () => Assert.Null(entry.ModifiedOnUtc));
    }

    [Fact]
    public void CreateWithValues_RequiresBothDurationAndEnergy() {
        var userId = UserId.New();
        var day = ExerciseDay.FromDateTimeEncoding(new DateTime(2026, 3, 15));

        Assert.Throws<ArgumentNullException>("duration", () =>
            ExerciseEntry.CreateWithValues(userId, day, ExerciseType.Running, null!, BurnedEnergy.FromKilocalories(100)));
        Assert.Throws<ArgumentNullException>("energy", () =>
            ExerciseEntry.CreateWithValues(userId, day, ExerciseType.Running, ExerciseDuration.FromMinutes(30), null!));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(1441)]
    public void Create_WithInvalidDuration_Throws(int minutes) {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            ExerciseEntry.Create(UserId.New(), DateTime.UtcNow, ExerciseType.Running, minutes, 200));
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(10001)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void Create_WithInvalidCalories_Throws(double calories) {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            ExerciseEntry.Create(UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, calories));
    }

    [Fact]
    public void Create_WithZeroCalories_Succeeds() {
        var entry = ExerciseEntry.Create(UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 0);

        Assert.Equal(0, entry.CaloriesBurned);
    }

    [Fact]
    public void Create_RoundsCaloriesToOneDecimal() {
        var entry = ExerciseEntry.Create(UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 123.456);

        Assert.Equal(123.5, entry.CaloriesBurned);
    }

    [Fact]
    public void Create_NormalizesDateToUtcDate() {
        var localDate = new DateTime(2026, 3, 15, 14, 30, 0, DateTimeKind.Local);
        var entry = ExerciseEntry.Create(UserId.New(), localDate, ExerciseType.Running, 30, 100);

        Assert.Equal(DateTimeKind.Utc, entry.Date.Kind);
        Assert.Equal(TimeSpan.Zero, entry.Date.TimeOfDay);
    }

    [Fact]
    public void Create_TrimsOptionalName() {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100, name: "  Morning Jog  ");

        Assert.Equal("Morning Jog", entry.Name);
    }

    [Fact]
    public void Create_WithTooLongName_Throws() {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            ExerciseEntry.Create(
                UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100,
                name: new string('n', 257)));
    }

    [Fact]
    public void Create_WithTooLongNotes_Throws() {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            ExerciseEntry.Create(
                UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100,
                notes: new string('n', 501)));
    }

    [Fact]
    public void Create_WithWhitespaceName_SetsNull() {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100, name: "   ");

        Assert.Null(entry.Name);
    }

    [Fact]
    public void Update_WithSameValues_DoesNotSetModifiedOnUtc() {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100);

        entry.Update(exerciseType: ExerciseType.Running);

        Assert.Null(entry.ModifiedOnUtc);
    }

    [Theory]
    [InlineData(ExerciseType.Cycling, 30, 100, "Run", "Road")]
    [InlineData(ExerciseType.Running, 45, 100, "Run", "Road")]
    [InlineData(ExerciseType.Running, 30, 123.5, "Run", "Road")]
    [InlineData(ExerciseType.Running, 30, 100, "Jog", "Road")]
    [InlineData(ExerciseType.Running, 30, 100, "Run", "Track")]
    public void UpdateValues_WhenOnlyOneFieldChanges_RecordsModification(
        ExerciseType type, int minutes, double calories, string name, string notes) {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100, "Run", "Road");

        entry.UpdateValues(type, ExerciseDuration.FromMinutes(minutes), BurnedEnergy.FromKilocalories(calories),
            name: name, notes: notes);

        Assert.Multiple(
            () => Assert.NotNull(entry.ModifiedOnUtc),
            () => Assert.Equal(type, entry.ExerciseType),
            () => Assert.Equal(minutes, entry.DurationMinutes),
            () => Assert.Equal(calories, entry.CaloriesBurned),
            () => Assert.Equal(name, entry.Name),
            () => Assert.Equal(notes, entry.Notes));
    }

    [Theory]
    [InlineData(DateTimeKind.Local, 0)]
    [InlineData(DateTimeKind.Local, 23)]
    [InlineData(DateTimeKind.Unspecified, 0)]
    [InlineData(DateTimeKind.Unspecified, 23)]
    public void Update_ChangingOnlyDay_UsesUtcForInstantsAndPreservesCalendarDates(DateTimeKind kind, int hour) {
        var instant = new DateTime(2026, 3, 15, hour, 30, 0, DateTimeKind.Utc);
        DateTime input = kind == DateTimeKind.Local ? instant.ToLocalTime() : DateTime.SpecifyKind(instant, kind);
        var entry = ExerciseEntry.Create(UserId.New(), instant.AddDays(-2), ExerciseType.Running, 30, 100);

        entry.Update(date: input);

        Assert.Multiple(
            () => Assert.NotNull(entry.ModifiedOnUtc),
            () => Assert.Equal(instant.Date, entry.Date),
            () => Assert.Equal(DateTimeKind.Utc, entry.Date.Kind));
    }

    [Theory]
    [InlineData((ExerciseType)999, 45, 200)]
    [InlineData(ExerciseType.Strength, 0, 200)]
    [InlineData(ExerciseType.Strength, 45, -1)]
    public void Update_WithInvalidInput_RejectsEntireChange(ExerciseType type, int minutes, double calories) {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100);

        Assert.Throws<ArgumentOutOfRangeException>(() => entry.Update(type, minutes, calories));
        Assert.Multiple(
            () => Assert.Equal(ExerciseType.Running, entry.ExerciseType),
            () => Assert.Equal(30, entry.DurationMinutes),
            () => Assert.Equal(100, entry.CaloriesBurned),
            () => Assert.Null(entry.ModifiedOnUtc));
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    public void UpdateValues_ClearingAlreadyEmptyFields_OnlyRecordsADayChange(int daysLater, bool modified) {
        var instant = new DateTime(2026, 3, 15, 23, 30, 0, DateTimeKind.Utc);
        var entry = ExerciseEntry.Create(UserId.New(), instant, ExerciseType.Running, 30, 100);
        DateTime requested = instant.AddDays(daysLater);

        entry.UpdateValues(clearName: true, clearNotes: true, day: ExerciseDay.FromDateTimeEncoding(requested));

        Assert.Multiple(
            () => Assert.Equal(modified, entry.ModifiedOnUtc.HasValue),
            () => Assert.Equal(requested.Date, entry.Date),
            () => Assert.Equal(30, entry.DurationMinutes),
            () => Assert.Equal(100, entry.CaloriesBurned));
    }

    [Fact]
    public void Update_ClearName_SetsNameToNull() {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100, name: "Jog");

        entry.Update(clearName: true);

        Assert.Null(entry.Name);
        Assert.NotNull(entry.ModifiedOnUtc);
    }

    [Fact]
    public void Update_ClearNotes_SetsNotesToNull() {
        var entry = ExerciseEntry.Create(
            UserId.New(), DateTime.UtcNow, ExerciseType.Running, 30, 100, notes: "Easy run");

        entry.Update(clearNotes: true);

        Assert.Null(entry.Notes);
    }
}
