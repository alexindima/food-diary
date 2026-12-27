using System.Globalization;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Application.Common;
using FoodDiary.Modules.Dashboard.Application.Models;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.DailyAdvices.Contracts.Queries.GetDailyAdvice;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalories;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalorieTotals;
using FoodDiary.Modules.Exercises.Contracts.Models;
using FoodDiary.Modules.Cycles.Contracts.Queries.GetCurrentCycle;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dashboard.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class DashboardCalendarTests {
    [Theory]
    [InlineData("unknown/zone", 2026, 9, 20)]
    [InlineData("UTC", 1, 1, 1)]
    [InlineData("UTC", 9999, 12, 31)]
    public async Task Context_WithInvalidCalendar_RejectsBeforeReadingUser(string zoneId, int year, int month, int day) {
        IDashboardUserContextService users = Substitute.For<IDashboardUserContextService>();
        var loader = new DashboardSectionDataLoader(Substitute.For<ISender>(), users, Substitute.For<IDashboardReadService>());
        var request = new DashboardSnapshotRequest(Guid.NewGuid(), new DateTime(year, month, day), DateTo: null, "en", 7, 1, 10, TimeZoneId: zoneId);

        Result<DashboardBuildContext> result = await loader.CreateBuildContextAsync(request, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Empty(users.ReceivedCalls());
    }

    [Fact]
    public async Task Context_WithSkippedCalendarDay_RejectsBeforeReadingUser() {
        var date = new DateTime(2012, 1, 1);
        var transitionStart = TimeZoneInfo.TransitionTime.CreateFixedDateRule(DateTime.MinValue, 1, 1);
        var transitionEnd = TimeZoneInfo.TransitionTime.CreateFixedDateRule(DateTime.MinValue, 12, 31);
        // Complete calendar-year rules model a 24-hour offset jump at the year boundary.
        var zone = TimeZoneInfo.CreateCustomTimeZone("test-dateline", TimeSpan.Zero, "test", "test", "test", [
            TimeZoneInfo.AdjustmentRule.CreateAdjustmentRule(new DateTime(2011, 1, 1), date.AddDays(-1),
                TimeSpan.Zero, transitionStart, transitionEnd, TimeSpan.FromHours(-10)),
            TimeZoneInfo.AdjustmentRule.CreateAdjustmentRule(date, new DateTime(2012, 12, 31),
                TimeSpan.Zero, transitionStart, transitionEnd, TimeSpan.FromHours(14)),
        ]);
        var user = User.Create("skipped-calendar@example.com", "hash");
        var request = new DashboardSnapshotRequest(user.Id.Value, date, DateTo: null, "en", 7, 1, 10);
        IDashboardUserContextService users = Substitute.For<IDashboardUserContextService>();
        var loader = new DashboardSectionDataLoader(Substitute.For<ISender>(), users, Substitute.For<IDashboardReadService>());

        Result<DashboardBuildContext> result = await loader.CreateBuildContextAsync(request, user.Id, zone, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Calendar day does not exist", result.Error.Message, StringComparison.Ordinal);
        Assert.Empty(users.ReceivedCalls());
    }

    public static IEnumerable<object[]> CalendarCases() {
        string[] zones = ["UTC", "Asia/Tbilisi", "America/Los_Angeles", "America/St_Johns", "Asia/Kathmandu", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Europe/Berlin", "Australia/Lord_Howe"];
        string[] dates = ["2024-02-29", "2026-01-01", "2026-03-08", "2026-03-29", "2026-04-05", "2026-10-04", "2026-10-25", "2026-11-01", "2026-12-31"];
        foreach (string zone in zones) {
            foreach (string date in dates) {
                yield return [zone, date];
            }
        }
    }

    [Theory]
    [InlineData("Asia/Tbilisi", "2026-10-12", "2026-10-11T20:00:00Z", "2026-10-12T20:00:00Z")]
    [InlineData("America/Los_Angeles", "2026-03-08", "2026-03-08T08:00:00Z", "2026-03-09T07:00:00Z")]
    [InlineData("Asia/Kathmandu", "2026-10-12", "2026-10-11T18:15:00Z", "2026-10-12T18:15:00Z")]
    public async Task ClientCalendar_UsesSavedClientZoneInsteadOfCallerZone(string zoneId, string dateText, string startUtc, string endUtc) {
        var user = User.Create("client-calendar@example.com", "hash");
        var profile = new DashboardUserContextModel(Id: user.Id.Value, DashboardLayoutJson: null,
            DesiredWeightKg: null, DesiredWaistCm: null, HydrationGoal: null, WaterGoal: null, ProteinTarget: null,
            FatTarget: null, CarbTarget: null, FiberTarget: null, CalorieSchedule: default, TimeZoneId: zoneId);
        IDashboardUserContextService users = Substitute.For<IDashboardUserContextService>();
        users.GetAccessibleDashboardUserAsync(user.Id, Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>()).Returns(Result.Success(profile));
        var loader = new DashboardSectionDataLoader(Substitute.For<ISender>(), users, Substitute.For<IDashboardReadService>());
        var date = DateTime.ParseExact(dateText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var request = new DashboardSnapshotRequest(user.Id.Value, date, DateTo: null, Locale: "en", TrendDays: 7,
            Page: 1, PageSize: 10, TimeZoneId: "UTC", UseUserTimeZone: true);

        DashboardBuildContext result = ResultAssert.Success(await loader.CreateBuildContextAsync(request, CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(DateTime.Parse(startUtc, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal), result.DayStart),
            () => Assert.Equal(DateTime.Parse(endUtc, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal).AddTicks(-1), result.DayEnd),
            () => Assert.Equal(date, result.Calendar.Date),
            () => Assert.Equal(zoneId, result.Calendar.TimeZone.Id));
        await users.Received(1).GetAccessibleDashboardUserAsync(user.Id, Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Context_WithoutTdee_OnlyReadsTheSelectedDayWhenExerciseIsVisible(bool includeExercise) {
        var user = User.Create("sections@example.com", "hash");
        var date = new DateTime(2026, 10, 25, 0, 0, 0, DateTimeKind.Utc);
        var request = new DashboardSnapshotRequest(user.Id.Value, date, DateTo: null, "en", 7, 1, 10,
            Sections: DashboardSnapshotSections.All with { IncludeExercise = includeExercise, IncludeTdee = false },
            UserContext: new DashboardUserContextModel(user.Id.Value, user.DashboardLayoutJson,
                user.DesiredWeightKg, user.DesiredWaistCm, user.HydrationGoal, user.WaterGoal, user.ProteinTarget,
                user.FatTarget, user.CarbTarget, user.FiberTarget, default), TimeZoneId: "Europe/Berlin");
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadExerciseCaloriesQuery>(), CancellationToken.None).Returns(250d);
        var loader = new DashboardSectionDataLoader(sender, Substitute.For<IDashboardUserContextService>(), Substitute.For<IDashboardReadService>());
        DashboardBuildContext context = ResultAssert.Success(await loader.CreateBuildContextAsync(request, CancellationToken.None));

        ExerciseCalorieTotals totals = await loader.LoadCaloriesBurnedAsync(context, CancellationToken.None);

        Assert.Null(context.Calendar.AnalysisDateFrom);
        Assert.Equal(includeExercise ? 250 : 0, totals.Day);
        await sender.Received(includeExercise ? 1 : 0).Send(Arg.Is<ReadExerciseCaloriesQuery>(query => query.DateUtc == date), CancellationToken.None);
        await sender.DidNotReceive().Send(Arg.Any<ReadExerciseCalorieTotalsQuery>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [MemberData(nameof(CalendarCases))]
    public async Task Context_SeparatesCalendarDateFromInstant_AndForwardsDateToSections(string zoneId, string dateText) {
        var day = DateOnly.ParseExact(dateText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
        var date = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var user = User.Create("dashboard-calendar@example.com", "hash");
        var request = new DashboardSnapshotRequest(user.Id.Value, date, DateTo: null, "en", 30, 1, 10,
            UserContext: new DashboardUserContextModel(user.Id.Value, user.DashboardLayoutJson,
                user.DesiredWeightKg, user.DesiredWaistCm, user.HydrationGoal, user.WaterGoal, user.ProteinTarget,
                user.FatTarget, user.CarbTarget, user.FiberTarget, default), TimeZoneId: zoneId);
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<GetCurrentCycleQuery>(), Arg.Any<CancellationToken>()).Returns(Result.Success<CycleModel?>(value: null));
        var loader = new DashboardSectionDataLoader(sender, Substitute.For<IDashboardUserContextService>(), Substitute.For<IDashboardReadService>());
        using var cancellation = new CancellationTokenSource();
        DashboardBuildContext context = ResultAssert.Success(await loader.CreateBuildContextAsync(request, cancellation.Token));
        Assert.Equal(TimeZoneInfo.ConvertTimeToUtc(day.ToDateTime(TimeOnly.MinValue), zone), context.DayStart);
        Assert.Equal(TimeZoneInfo.ConvertTimeToUtc(day.AddDays(1).ToDateTime(TimeOnly.MinValue), zone).AddTicks(-1), context.DayEnd);
        Assert.Equal(date, context.Calendar.Date);
        Assert.Equal(date, context.Calendar.DateTo);
        Assert.Equal(date.AddDays(-29), context.Calendar.TrendDateFrom);
        Assert.Equal(1, context.PeriodDays);
        await loader.LoadAdviceAsync(context, cancellation.Token);
        Assert.Equal(date.AddDays(-28), context.Calendar.AnalysisDateFrom);
        sender.Send(Arg.Any<ReadExerciseCalorieTotalsQuery>(), cancellation.Token).Returns(new ExerciseCalorieTotals(220, 520));
        ExerciseCalorieTotals totals = await loader.LoadCaloriesBurnedAsync(context, cancellation.Token);
        Assert.Equal(220, totals.Day);
        Assert.Equal(520, totals.Period);
        await loader.LoadCycleAsync(request, context, cancellation.Token);
        await sender.Received(1).Send(Arg.Is<GetDailyAdviceQuery>(query => query.Date == date), cancellation.Token);
        await sender.Received(1).Send(Arg.Is<ReadExerciseCalorieTotalsQuery>(query =>
            query.UserId == user.Id && query.DateFrom == date.AddDays(-28) && query.DateTo == date), cancellation.Token);
        await sender.DidNotReceive().Send(Arg.Any<ReadExerciseCaloriesQuery>(), Arg.Any<CancellationToken>());
        await sender.Received(1).Send(Arg.Is<GetCurrentCycleQuery>(query => query.CurrentDate == day), cancellation.Token);
    }
}
