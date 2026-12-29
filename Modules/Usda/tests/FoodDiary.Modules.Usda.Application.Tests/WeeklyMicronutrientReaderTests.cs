using FoodDiary.Modules.Usda.Application.Abstractions.Common;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Usda.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class WeeklyMicronutrientReaderTests {
    private static readonly DateTime Start = new(2026, 12, 20, 20, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime End = Start.AddDays(7);
    private static readonly TimeZoneInfo Zone = TimeZoneInfo.CreateCustomTimeZone("UTC+4", TimeSpan.FromHours(4), "UTC+4", "UTC+4");
    private readonly UserId _owner = UserId.New();
    private readonly IUsdaMealNutritionReadService _meals = Substitute.For<IUsdaMealNutritionReadService>();
    private readonly IUsdaFoodReadModelRepository _catalog = Substitute.For<IUsdaFoodReadModelRepository>();

    [Fact]
    public async Task CompleteMetrics_AreGroupedInLocalTimeAndScaledByGramsIncludingRepeatedFoodsAndExplicitZero() {
        using var source = new CancellationTokenSource();
        _meals.GetWeeklyPortionsAsync(_owner, Start, End, 501, source.Token).Returns((IReadOnlyList<UsdaWeeklyPortion>)[
            new(Start, 50, 1), new(Start.AddHours(12), 150, 1), new(Start.AddHours(19), 50, 2),
            new(Start.AddDays(1), 120, 2), new(Start.AddDays(2), 100, 1), new(Start.AddDays(2), 1, FdcId: null),
        ]);
        _catalog.GetWeeklyNutrientsAsync(Arg.Is<int[]>(ids => Enumerable.SequenceEqual(ids, new[] { 1, 2 })),
            Arg.Is<int[]>(ids => ids.Length == 7), source.Token).Returns((IReadOnlyList<UsdaWeeklyNutrient>)[
                new(1, 1162, 15, "MG", 90, "mg"), new(2, 1162, 0, "mg", 90, "mg"),
                new(2, 1178, 0.5, "UG", 2.4, "mcg"),
                new(1, 1087, 1, "mg", 1300, "mg"), new(2, 1087, 10, "g", 1300, "mg"),
                new(2, 1090, 1, "mg", 420, "mcg"),
            ]);
        var reader = new WeeklyMicronutrientReader(_meals, _catalog);
        IReadOnlyList<WeeklyMicronutrientDay> rows = await reader.ReadAsync(_owner, Start, End, Zone, source.Token);

        var monday = new DateOnly(2026, 12, 21);
        Assert.Equal([
            new WeeklyMicronutrientDay(monday, "vitamin_c_mg", 30, 90),
            new WeeklyMicronutrientDay(monday.AddDays(1), "vitamin_c_mg", 0, 90),
            new WeeklyMicronutrientDay(monday.AddDays(1), "vitamin_b12_ug", 0.6, 2.4),
        ], rows);
        Assert.Single(_catalog.ReceivedCalls());
    }

    [Fact]
    public async Task PartialBoundaryDaysAndDaysWithoutValidMassOrLocalLinks_AreNotSentToTheCatalog() {
        DateTime from = Start.AddMinutes(1);
        DateTime until = End.AddMinutes(-1);
        _meals.GetWeeklyPortionsAsync(_owner, from, until, 501, CancellationToken.None).Returns((IReadOnlyList<UsdaWeeklyPortion>)[
            new(from, 100, 1), new(Start.AddDays(1), 0, 2), new(Start.AddDays(2), double.NaN, 2),
            new(Start.AddDays(3), 100, FdcId: null), new(until.AddMinutes(-1), 100, 2),
        ]);
        var reader = new WeeklyMicronutrientReader(_meals, _catalog);

        Assert.Empty(await reader.ReadAsync(_owner, from, until, Zone, CancellationToken.None));
        Assert.Empty(_catalog.ReceivedCalls());
    }

    [Theory]
    [InlineData(3, 29, 23)]
    [InlineData(10, 25, 25)]
    public async Task DaylightSavingDays_UseLocalMidnightsAndRequireValidUnitsAndReferences(int month, int day, int hours) {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");
        var date = new DateOnly(2026, month, day);
        DateTime from = TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(TimeOnly.MinValue), zone);
        DateTime until = from.AddHours(hours);
        _meals.GetWeeklyPortionsAsync(_owner, from, until, 501, CancellationToken.None).Returns((IReadOnlyList<UsdaWeeklyPortion>)[
            new(from, 75, 1), new(until.AddMicroseconds(-1), 25, 2),
        ]);
        _catalog.GetWeeklyNutrientsAsync(Arg.Any<int[]>(), Arg.Any<int[]>(), CancellationToken.None)
            .Returns((IReadOnlyList<UsdaWeeklyNutrient>)[
                new(1, 1178, 1, "µg", 2.4, "mcg"), new(2, 1178, 3, "UG", 2.4, "mcg"),
                new(1, 1093, 50, "mg", 2300, "mg"), new(2, 1093, 10, "mg", 2300, "mg"),
                new(1, 1162, 15, "mg", 90, "mg"), new(2, 1162, 15, "mg", 60, "mg"),
                new(1, 1089, 9, "mg", 0, "mg"), new(2, 1089, 2, "mg", 0, "mg"),
                new(1, 1090, 25, "mg", 420, "mg"), new(2, 1090, double.NaN, "mg", 420, "mg"),
            ]);
        var reader = new WeeklyMicronutrientReader(_meals, _catalog);

        IReadOnlyList<WeeklyMicronutrientDay> rows = await reader.ReadAsync(_owner, from, until, zone, CancellationToken.None);

        Assert.Equal([
            new WeeklyMicronutrientDay(date, "sodium_mg", 40, 2300),
            new WeeklyMicronutrientDay(date, "vitamin_b12_ug", 1.5, 2.4),
        ], rows);
    }

    [Fact]
    public async Task InvalidRangeCancellationAndOverflow_DoNotProducePartialNutrients() {
        _meals.GetWeeklyPortionsAsync(_owner, Start, End, 501, CancellationToken.None).Returns(
            Enumerable.Repeat(new UsdaWeeklyPortion(Start, 1, 1), 501).ToArray());
        var reader = new WeeklyMicronutrientReader(_meals, _catalog);
        await Assert.ThrowsAsync<ArgumentException>("endUtc", () =>
            reader.ReadAsync(_owner, Start, End.AddDays(2), Zone, CancellationToken.None));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            reader.ReadAsync(_owner, Start, End, Zone, new CancellationToken(canceled: true)));
        Assert.Empty(await reader.ReadAsync(_owner, Start, End, Zone, CancellationToken.None));
        Assert.Single(_meals.ReceivedCalls());
        Assert.Empty(_catalog.ReceivedCalls());
    }
}
