using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class WeeklyAnalysisPeriodTests {
    private static readonly DateOnly Monday = new(2026, 12, 28);

    [Theory]
    [InlineData(true, true, true)]
    [InlineData(true, false, false)]
    [InlineData(false, true, false)]
    public void InvitationRequiresAdmissionAndActiveReportJobs(bool schedule, bool process, bool available) {
        var pilot = UserId.New();
        var other = UserId.New();
        var options = new WeeklyAnalysisOptions {
            EnabledFromUtc = DateTimeOffset.UnixEpoch,
            AllEligibleUsers = true,
            AllEligibleFromUtc = DateTimeOffset.MaxValue,
            SchedulerEnabled = schedule,
            ProcessingEnabled = process,
            PilotFromUtc = { [pilot.Value.ToString("D")] = DateTimeOffset.UnixEpoch },
        };
        var policy = new WeeklyAnalysisOfferPolicy(options, TimeProvider.System);
        Assert.Equal(available, policy.IsAvailable(pilot));
        Assert.False(policy.IsAvailable(other));
    }

    [Fact]
    public void RestartedSweepsBoundWorkAndRecoverEveryOldMonday() {
        var start = new DateTime(2025, 1, 6, 0, 0, 0, DateTimeKind.Utc);
        DateTime now = start.AddDays(364).AddHours(10);
        var seen = new HashSet<DateOnly>();
        for (int tick = 0; tick < 26; tick++) {
            DateOnly[] weeks = [.. WeeklyAnalysisScheduler.Closures(start, now.AddMinutes(5 * tick))];
            Assert.InRange(weeks.Length, 2, 4);
            Assert.Equal(DateOnly.FromDateTime(now.AddDays(-7)), weeks[0]);
            seen.UnionWith(weeks);
        }
        Assert.Equal(53, seen.Count);
    }

    [Fact]
    public void ReadinessUsesLocalDeadlinesAndKeepsFailuresInTheDenominator() {
        var morning = new DateTime(2027, 1, 4, 6, 0, 0, DateTimeKind.Utc);
        var row = new AnalysisMonitoringRow(AnalysisKind.Week, AnalysisStatus.Completed, Monday, "Europe/Moscow",
            morning.AddHours(-9), morning.AddHours(-2), Retry: null, morning, Prepared: true, Viewed: true, 1);
        AnalysisMonitoringRow pending = row with { Status = AnalysisStatus.Pending, Completed = null, Viewed = false };
        AnalysisMonitoringRow[] rows = [
            row, row with { Completed = morning.AddMinutes(15) }, row with { Completed = morning.AddMinutes(17) },
            row with { Kind = AnalysisKind.Trial }, row with { Zone = "UTC" },
            pending with { Status = AnalysisStatus.Cancelled }, pending with { Status = AnalysisStatus.LinkedToTrial },
            pending with { Status = AnalysisStatus.InsufficientData }, pending with { Status = AnalysisStatus.Failed },
            pending with { Prepared = false }, pending with { Status = AnalysisStatus.RetryScheduled, Retry = morning.AddHours(1) },
        ];
        WeeklyAnalysisMetrics.Snapshot before = WeeklyAnalysisMetrics.Calculate(rows, morning.AddMinutes(14));
        Assert.Equal(0, before.Counts.Single(x => Equals(x.Tags[0].Value, "due_0915")).Value);
        WeeklyAnalysisMetrics.Snapshot after = WeeklyAnalysisMetrics.Calculate(rows, morning.AddMinutes(18));
        Dictionary<string, long> counts = after.Counts.ToDictionary(x => (string)x.Tags[0].Value!, x => x.Value, StringComparer.Ordinal);
        Assert.Equal(6, counts["due_0900"]);
        Assert.Equal(5, counts["assessed_0900"]);
        Assert.Equal(1, counts["ready_0900"]);
        Assert.Equal(6, counts["due_0915"]);
        Assert.Equal(5, counts["assessed_0915"]);
        Assert.Equal(2, counts["ready_0915"]);
        Assert.Equal(1, counts["failed"]);
        Assert.Equal(1, counts["unassessed"]);
        Assert.Equal(1, counts["queued"]);
        Assert.Equal(1, counts["retry"]);
        Assert.Equal(TimeSpan.FromMinutes(138).TotalSeconds, after.Oldest);
        AnalysisMonitoringRow delayed = pending with { Status = AnalysisStatus.RetryScheduled, Retry = morning.AddHours(1) };
        Assert.Equal(0, WeeklyAnalysisMetrics.Calculate([delayed], morning).Oldest);
        Assert.Equal(60, WeeklyAnalysisMetrics.Calculate([delayed], morning.AddMinutes(61)).Oldest);
    }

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
