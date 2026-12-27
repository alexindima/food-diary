using FoodDiary.Modules.WeeklyCheckIn.Application.Services;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class WeeklyAnalysisPeriodTests {
    private static readonly DateOnly Monday = new(2026, 12, 28);

    [Theory]
    [InlineData(100)]
    [InlineData(1000)]
    public void MorningQueue_SimulatesMinuteTicksAndTwoSecondProvider(int users) {
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(Monday, "UTC")!;
        DateTime morning = week.MondayAtUtc(6);
        DateTime deadline = week.MondayAtUtc(9);
        DateTime[] lanes = [morning, morning, morning];
        DateTime[] slots = [.. Enumerable.Range(1, users)
            .Select(i => week.SlotUtc(new Guid(i, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))).Order()];
        int ready = 0;
        foreach (DateTime slot in slots) {
            int lane = Array.IndexOf(lanes, lanes.Min());
            DateTime tick = morning.AddMinutes(Math.Ceiling((slot - morning).TotalMinutes));
            DateTime start = lanes[lane] > tick ? lanes[lane] : tick;
            lanes[lane] = start.AddSeconds(2);
            if (lanes[lane] <= deadline) {
                ready++;
            }
        }
        Assert.True(ready >= users * 0.98);
        Assert.InRange(lanes.Max(), morning, deadline.AddMinutes(1));
    }

    [Fact]
    public void Slot_ReplaysInLocalMorningAfterDaylightSavingChange() {
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(new DateOnly(2026, 3, 2), "America/New_York")!;
        var owner = Guid.NewGuid();
        DateTime slot = week.SlotUtc(owner);
        Assert.Equal(slot, week.SlotUtc(owner));
        Assert.InRange(TimeZoneInfo.ConvertTimeFromUtc(slot, week.Zone).Hour, 6, 8);
    }

    [Theory]
    [InlineData(3, 2, 167)]
    [InlineData(10, 26, 169)]
    public void Week_UsesBothLocalMidnightsAcrossOffsetChange(int month, int day, int hours) {
        var local = new DateOnly(2026, month, day);
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(local, "America/New_York")!;
        Assert.Equal(TimeSpan.FromHours(hours), week.EndUtc - week.StartUtc);
        Assert.Equal(DateTimeKind.Utc, week.EndUtc.Kind);
        Assert.Equal(local.AddDays(7).ToDateTime(TimeOnly.MinValue), TimeZoneInfo.ConvertTimeFromUtc(week.EndUtc, week.Zone));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("unknown/zone")]
    public void UnknownZone_DefersBothKindsOfReport(string? zoneId) {
        var start = Monday.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        Assert.Null(WeeklyAnalysisPeriod.Week(Monday, zoneId));
        Assert.Null(WeeklyAnalysisPeriod.Trial(start, start.AddDays(7), zoneId));
    }

    [Fact]
    public void Week_UniqueLocalKeySurvivesYearBoundaryAndFractionalOffset() {
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(Monday, "Asia/Kathmandu")!;
        Assert.Equal(Monday, week.LocalStart);
        Assert.Equal(new DateTime(2026, 12, 27, 18, 15, 0, DateTimeKind.Utc), week.StartUtc);
        Assert.Equal(new DateTime(2027, 1, 3, 18, 15, 0, DateTimeKind.Utc), week.EndUtc);
        Assert.Throws<ArgumentException>(() => WeeklyAnalysisPeriod.Week(Monday.AddDays(1), "UTC"));
    }

    [Fact]
    public void Coverage_UsesLastInstantOfWeekEvenWhenGenerationIsLate() {
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(Monday, "UTC")!;
        Assert.True(week.CoveredAtClose(week.StartUtc, week.EndUtc));
        Assert.True(week.CoveredAtClose(week.StartUtc, week.EndUtc.AddHours(3)));
        Assert.True(week.CoveredAtClose(week.EndUtc.AddTicks(-1), expiresAtUtc: null));
        Assert.False(week.CoveredAtClose(week.EndUtc, expiresAtUtc: null));
        Assert.False(week.CoveredAtClose(week.StartUtc, week.EndUtc.AddTicks(-1)));
    }

    [Theory]
    [InlineData(0, 5)]
    [InlineData(2, 14)]
    [InlineData(5, 12)]
    public void Trial_PreservesInstantsAcrossCalendarWeeks(int day, int hour) {
        var start = Monday.AddDays(day).ToDateTime(new TimeOnly(hour, 0), DateTimeKind.Utc);
        WeeklyAnalysisPeriod trial = WeeklyAnalysisPeriod.Trial(start, start.AddDays(7), "UTC")!;
        Assert.Equal(start, trial.StartUtc);
        Assert.Equal(start.AddDays(7), trial.EndUtc);
        Assert.Throws<ArgumentException>(() => WeeklyAnalysisPeriod.Trial(start, start, "UTC"));
        Assert.Throws<ArgumentException>(() => WeeklyAnalysisPeriod.Trial(DateTime.SpecifyKind(start, DateTimeKind.Unspecified), trial.EndUtc, "UTC"));
    }

    [Theory]
    [InlineData(0, true)]
    [InlineData(1, false)]
    public void Overlap_CountsFourWholeLocalDaysEvenWhenTheyLastOnly95Hours(int extraMinutes, bool shared) {
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(new DateOnly(2026, 3, 2), "America/New_York")!;
        DateTime thursday = new DateTime(2026, 3, 5, 5, 0, 0, DateTimeKind.Utc).AddMinutes(extraMinutes);
        WeeklyAnalysisPeriod trial = WeeklyAnalysisPeriod.Trial(thursday, thursday.AddDays(7), "America/New_York")!;
        Assert.Equal(shared, week.IsCoveredByTrial(trial));
    }
}
