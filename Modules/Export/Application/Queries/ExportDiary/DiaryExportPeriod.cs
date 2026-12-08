namespace FoodDiary.Modules.Export.Application.Queries.ExportDiary;

internal sealed record DiaryExportPeriod {
    public const int MaxRangeDays = 366;
    public DateTime From { get; }
    public DateTime To { get; }
    public DiaryDisplayOffset DisplayOffset { get; }
    public TimeZoneInfo? TimeZone { get; }
    public bool DateToExclusive { get; }
    public DateTime LastIncludedUtc => DateToExclusive ? To.AddTicks(-1) : To;

    private DiaryExportPeriod(DateTime from, DateTime to, DiaryDisplayOffset displayOffset, TimeZoneInfo? timeZone, bool dateToExclusive) {
        From = from;
        To = to;
        DisplayOffset = displayOffset;
        TimeZone = timeZone;
        DateToExclusive = dateToExclusive;
    }

    public static DiaryExportPeriod FromResolvedRange(
        DateTime from, DateTime to, DiaryDisplayOffset displayOffset, TimeZoneInfo? timeZone = null, bool dateToExclusive = false) {
        ArgumentNullException.ThrowIfNull(displayOffset);
        if (from > to || (dateToExclusive && from == to)) {
            throw new ArgumentException("Invalid diary export period.", nameof(from));
        }

        var period = new DiaryExportPeriod(from, to, displayOffset, timeZone, dateToExclusive);
        if (timeZone is null) {
            _ = period.GetDate(from);
            _ = period.GetDate(period.LastIncludedUtc);
        }
        bool rangeTooLong = timeZone is null
            ? (to - from).TotalDays > MaxRangeDays
            : period.GetDate(period.LastIncludedUtc).DayNumber - period.GetDate(from).DayNumber >= MaxRangeDays;
        return rangeTooLong ? throw new ArgumentException("Invalid diary export period.", nameof(from)) : period;
    }

    public DateOnly GetDate(DateTime utc) => DateOnly.FromDateTime(
        TimeZone is { } zone ? TimeZoneInfo.ConvertTimeFromUtc(utc, zone) : utc.Add(DisplayOffset.Value));

    public bool Contains(DateTime utc) => utc >= From && (DateToExclusive ? utc < To : utc <= To);
}
