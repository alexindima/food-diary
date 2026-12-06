using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminRegistrationConversion;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminRegistrationStats;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationConversion;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationStats;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
public sealed class AdminRegistrationStatsTests {
    private readonly IAdminDashboardMetricsReader _metrics = Substitute.For<IAdminDashboardMetricsReader>();

    [Fact]
    public async Task NoDates_DefaultsToTheCurrentTbilisiDateEvenWhenUtcIsStillYesterday() {
        DateTime from = new(2026, 11, 1, 20, 0, 0, DateTimeKind.Utc);
        DateTime to = from.AddDays(1);
        using var cancellation = new CancellationTokenSource();
        _metrics.CountRegistrationsAsync(from, to, cancellation.Token).Returns(12);
        var handler = new GetAdminRegistrationStatsQueryHandler(_metrics, new Clock());

        Result<AdminRegistrationStatsModel> result = await handler.Handle(new GetAdminRegistrationStatsQuery(), cancellation.Token);

        Assert.True(result.IsSuccess);
        Assert.Equal(new DateOnly(2026, 11, 2), result.Value.From);
        Assert.Equal(result.Value.From, result.Value.To);
        Assert.Equal("Asia/Tbilisi", result.Value.TimeZoneId);
        Assert.Equal(from, result.Value.FromUtc);
        Assert.Equal(to, result.Value.ToUtcExclusive);
        Assert.Equal(12, result.Value.RegistrationCount);
        Assert.True(result.Value.IncludesCurrentDay);
        await _metrics.Received(1).CountRegistrationsAsync(from, to, cancellation.Token);
    }

    [Theory]
    [InlineData(3, 8, 5, 4)]
    [InlineData(11, 1, 4, 5)]
    public async Task OneDate_UsesBothLocalMidnightsAroundDaylightSaving(int month, int day, int firstUtcHour, int nextUtcHour) {
        DateOnly date = new(2026, month, day);
        DateTime from = new(2026, month, day, firstUtcHour, 0, 0, DateTimeKind.Utc);
        DateTime to = new DateTime(2026, month, day, nextUtcHour, 0, 0, DateTimeKind.Utc).AddDays(1);
        var handler = new GetAdminRegistrationStatsQueryHandler(_metrics, new Clock());

        Result<AdminRegistrationStatsModel> result = await handler.Handle(
            new GetAdminRegistrationStatsQuery(To: date, TimeZoneId: "America/New_York"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(date, result.Value.From);
        Assert.Equal(date, result.Value.To);
        Assert.Equal(from, result.Value.FromUtc);
        Assert.Equal(to, result.Value.ToUtcExclusive);
        Assert.Equal(DateTimeKind.Utc, result.Value.FromUtc.Kind);
        Assert.Equal(DateTimeKind.Utc, result.Value.ToUtcExclusive.Kind);
        Assert.Equal(month == 11, result.Value.IncludesCurrentDay);
        await _metrics.Received(1).CountRegistrationsAsync(from, to, CancellationToken.None);
    }

    [Fact]
    public async Task ExplicitDates_IncludeTheLastLocalDayInAFractionalOffsetZone() {
        DateOnly first = new(2026, 6, 1);
        DateOnly last = new(2026, 6, 7);
        DateTime from = new(2026, 5, 31, 18, 15, 0, DateTimeKind.Utc);
        DateTime to = new(2026, 6, 7, 18, 15, 0, DateTimeKind.Utc);
        var handler = new GetAdminRegistrationStatsQueryHandler(_metrics, new Clock());

        Result<AdminRegistrationStatsModel> result = await handler.Handle(
            new GetAdminRegistrationStatsQuery(first, last, "Asia/Kathmandu"), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(first, result.Value.From);
        Assert.Equal(last, result.Value.To);
        Assert.False(result.Value.IncludesCurrentDay);
        await _metrics.Received(1).CountRegistrationsAsync(from, to, CancellationToken.None);
    }

    [Fact]
    public async Task InvalidZoneOrPeriod_IsRejectedBeforeAnyRead() {
        DateOnly past = new(2026, 11, 1);
        var handler = new GetAdminRegistrationStatsQueryHandler(_metrics, new Clock());

        Assert.True((await handler.Handle(new GetAdminRegistrationStatsQuery(TimeZoneId: "Mars/Olympus"), CancellationToken.None)).IsFailure);
        Assert.True((await handler.Handle(new GetAdminRegistrationStatsQuery(past, past.AddDays(-1)), CancellationToken.None)).IsFailure);
        Assert.True((await handler.Handle(new GetAdminRegistrationStatsQuery(past.AddDays(-366), past), CancellationToken.None)).IsFailure);
        Assert.True((await handler.Handle(new GetAdminRegistrationStatsQuery(past.AddDays(1), TimeZoneId: "UTC"), CancellationToken.None)).IsFailure);
        Assert.True((await handler.Handle(new GetAdminRegistrationStatsQuery(new DateOnly(1969, 12, 31)), CancellationToken.None)).IsFailure);
        await _metrics.DidNotReceive().CountRegistrationsAsync(Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Conversion_UsesLocalRegistrationDatesAndTheReportClockForObservation() {
        DateOnly date = new(2026, 11, 1);
        DateTime from = new(2026, 11, 1, 4, 0, 0, DateTimeKind.Utc);
        DateTime to = new(2026, 11, 2, 5, 0, 0, DateTimeKind.Utc);
        var clock = new Clock();
        DateTime observedAt = clock.GetUtcNow().UtcDateTime;
        using var cancellation = new CancellationTokenSource();
        _metrics.GetRegistrationConversionAsync(from, to, observedAt, cancellation.Token)
            .Returns(new AdminRegistrationConversionCounts(4, 3, 1, 2, 1));
        var handler = new GetAdminRegistrationConversionQueryHandler(_metrics, clock);

        Result<AdminRegistrationConversionModel> result = await handler.Handle(
            new GetAdminRegistrationConversionQuery(To: date, TimeZoneId: "America/New_York"), cancellation.Token);

        AdminRegistrationConversionModel report = ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(from, report.FromUtc),
            () => Assert.Equal(to, report.ToUtcExclusive),
            () => Assert.Equal(observedAt, report.ObservedAtUtc),
            () => Assert.True(report.IncludesCurrentDay),
            () => Assert.Equal(4, report.RegistrationCount),
            () => Assert.Equal(3, report.EmailConfirmedCount),
            () => Assert.Equal(1, report.PayingUserCount),
            () => Assert.Equal(2, report.TrialStartedCount),
            () => Assert.Equal(1, report.ActiveManualPremiumCount),
            () => Assert.Equal(0.25m, report.PaidConversionRate));
    }

    [Fact]
    public async Task Conversion_CutoffLimitsRegistrationWithoutLimitingPaymentObservation() {
        var clock = new Clock();
        DateTime observedAt = clock.GetUtcNow().UtcDateTime;
        DateTime from = new(2026, 11, 1, 20, 0, 0, DateTimeKind.Utc);
        DateTime cutoffUtc = from.AddMinutes(30);
        DateTimeOffset cutoff = new(2026, 11, 2, 0, 30, 0, TimeSpan.FromHours(4));
        _metrics.GetRegistrationConversionAsync(from, cutoffUtc, observedAt, CancellationToken.None)
            .Returns(new AdminRegistrationConversionCounts(6, 3, 1, 2, 0));
        var handler = new GetAdminRegistrationConversionQueryHandler(_metrics, clock);

        AdminRegistrationConversionModel report = ResultAssert.Success(
            await handler.Handle(new GetAdminRegistrationConversionQuery(RegisteredBeforeUtc: cutoff), CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(cutoffUtc, report.ToUtcExclusive),
            () => Assert.Equal(observedAt, report.ObservedAtUtc),
            () => Assert.Equal(6, report.RegistrationCount),
            () => Assert.Equal(1, report.PayingUserCount));
    }

    [Fact]
    public async Task Conversion_EmptyCohortHasNoRateAndInvalidDatesDoNotRead() {
        var clock = new Clock();
        DateTime observedAt = clock.GetUtcNow().UtcDateTime;
        DateTime from = new(2026, 11, 1, 20, 0, 0, DateTimeKind.Utc);
        DateTime to = from.AddDays(1);
        _metrics.GetRegistrationConversionAsync(from, to, observedAt, CancellationToken.None)
            .Returns(new AdminRegistrationConversionCounts(0, 0, 0, 0, 0));
        var handler = new GetAdminRegistrationConversionQueryHandler(_metrics, clock);

        AdminRegistrationConversionModel empty = ResultAssert.Success(
            await handler.Handle(new GetAdminRegistrationConversionQuery(), CancellationToken.None));
        Assert.Equal(0, empty.RegistrationCount);
        Assert.Null(empty.PaidConversionRate);

        await _metrics.Received(1).GetRegistrationConversionAsync(Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
        _metrics.ClearReceivedCalls();
        ResultAssert.Failure(await handler.Handle(new GetAdminRegistrationConversionQuery(TimeZoneId: "Mars/Olympus"), CancellationToken.None));
        ResultAssert.Failure(await handler.Handle(
            new GetAdminRegistrationConversionQuery(RegisteredBeforeUtc: new DateTimeOffset(observedAt.AddSeconds(1))), CancellationToken.None));
        ResultAssert.Failure(await handler.Handle(
            new GetAdminRegistrationConversionQuery(RegisteredBeforeUtc: new DateTimeOffset(from.AddSeconds(-1))), CancellationToken.None));
        await _metrics.DidNotReceive().GetRegistrationConversionAsync(Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    [ExcludeFromCodeCoverage]
    private sealed class Clock : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(2026, 11, 1, 21, 0, 0, TimeSpan.Zero);
    }
}
