using System.Buffers.Binary;
using System.Security.Cryptography;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

/// <summary>A half-open reporting interval. Its instants stay fixed after a change of profile zone.</summary>
internal sealed record WeeklyAnalysisPeriod {
    private const int TrialPriorityDays = 4;

    private WeeklyAnalysisPeriod(DateOnly localStart, TimeZoneInfo zone, DateTime startUtc, DateTime endUtc) {
        LocalStart = localStart;
        Zone = zone;
        StartUtc = startUtc;
        EndUtc = endUtc;
    }

    public DateOnly LocalStart { get; }
    public TimeZoneInfo Zone { get; }
    public DateTime StartUtc { get; }
    public DateTime EndUtc { get; }

    public static WeeklyAnalysisPeriod? Restore(DateOnly localStart, string zoneId, DateTime start, DateTime end) =>
        LocalCalendar.TryResolve(zoneId, offsetMinutes: null, out TimeZoneInfo zone)
            ? new WeeklyAnalysisPeriod(localStart, zone, start, end) : null;

    public static WeeklyAnalysisPeriod? Restore(WeeklyNutritionAnalysis report) =>
        LocalCalendar.TryResolve(report.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)
            ? new WeeklyAnalysisPeriod(report.LocalStart, zone, report.StartUtc, report.EndUtc)
            : null;

    public static WeeklyAnalysisPeriod? Week(DateOnly monday, string? zoneId) {
        if (monday.DayOfWeek != DayOfWeek.Monday) {
            throw new ArgumentException("Expected a local Monday.", nameof(monday));
        }
        if (zoneId is null || !LocalCalendar.TryResolve(zoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return null;
        }

        return new WeeklyAnalysisPeriod(monday, zone,
            LocalCalendar.StartOfDayUtc(monday, zone), LocalCalendar.StartOfDayUtc(monday.AddDays(7), zone));
    }

    public static WeeklyAnalysisPeriod? Trial(DateTime startUtc, DateTime endUtc, string? zoneId) {
        if (startUtc.Kind != DateTimeKind.Utc || endUtc.Kind != DateTimeKind.Utc || endUtc <= startUtc) {
            throw new ArgumentException("Expected an ordered UTC trial interval.", nameof(endUtc));
        }
        if (zoneId is null || !LocalCalendar.TryResolve(zoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return null;
        }

        return new WeeklyAnalysisPeriod(LocalCalendar.DateAt(startUtc, zone), zone, startUtc, endUtc);
    }

    // A grant ending at Monday midnight covers Sunday. One starting then cannot cover it.
    public bool CoveredAtClose(DateTime grantedAtUtc, DateTime? expiresAtUtc) =>
        grantedAtUtc < EndUtc && (expiresAtUtc is null || expiresAtUtc >= EndUtc);

    // Read-side coverage already includes the profile zone. Only the scheduler needs the grant basis.
    public static WeeklyAnalysisPeriod? AwaitedWeek(DateOnly monday, IReadOnlyList<AnalysisCoverage> intervals,
        DateTime admission, DateTime now) {
        WeeklyAnalysisPeriod? week = EligibleWeek(monday, intervals, fallbackZone: null, admission, now)?.Period;
        return week is not null && LocalCalendar.DateAt(now, week.Zone) == monday.AddDays(7) ? week : null;
    }

    // Both scheduler admission and the read-only waiting state must use the
    // entitlement and local midnight at close, even after a subscription change.
    public static (WeeklyAnalysisPeriod Period, AnalysisBasis Basis)? EligibleWeek(DateOnly monday,
        IReadOnlyList<AnalysisCoverage> intervals, string? fallbackZone, DateTime admission, DateTime now) {
        foreach (AnalysisCoverage window in intervals) {
            WeeklyAnalysisPeriod? week = Week(monday, window.TimeZoneId ?? fallbackZone);
            if (week is null || week.EndUtc > now || week.EndUtc <= admission || !week.CoveredAtClose(window.FromUtc, window.UntilUtc)) {
                continue;
            }
            if (window.HasPremiumRole && week.CoveredAtClose(window.FromUtc, window.PremiumEndsAtUtc)) {
                return (week, AnalysisBasis.Premium);
            }
            if (window.ManualEndsAtUtc >= week.EndUtc) {
                return (week, AnalysisBasis.ManualPremium);
            }
            break;
        }
        return null;
    }

    public DateTime SlotUtc(Guid owner) {
        Span<byte> key = stackalloc byte[20];
        owner.TryWriteBytes(key);
        BinaryPrimitives.WriteInt32LittleEndian(key[16..], LocalStart.DayNumber);
        uint seconds = BinaryPrimitives.ReadUInt32LittleEndian(SHA256.HashData(key)) % 10800;
        return MondayAtUtc(6).AddSeconds(seconds);
    }

    public DateTime MondayAtUtc(int hour) {
        var local = LocalStart.AddDays(7).ToDateTime(new TimeOnly(hour, 0));
        return TimeZoneInfo.ConvertTimeToUtc(local, Zone);
    }

    public AnalysisPeriod ToPeriod() => new(LocalStart, Zone.Id, StartUtc, EndUtc);

    public bool IsCoveredByTrial(WeeklyAnalysisPeriod trial) => IsCoveredByTrial(trial.StartUtc, trial.EndUtc);

    public bool IsCoveredByTrial(DateTime trialStart, DateTime trialEnd) {
        int completeDays = 0;
        DateTime start = StartUtc;
        for (int day = 1; day <= 7; day++) {
            DateTime end = LocalCalendar.StartOfDayUtc(LocalStart.AddDays(day), Zone);
            if (end > start && trialStart <= start && trialEnd >= end) {
                completeDays++;
            }
            start = end;
        }

        return completeDays >= TrialPriorityDays;
    }
}
