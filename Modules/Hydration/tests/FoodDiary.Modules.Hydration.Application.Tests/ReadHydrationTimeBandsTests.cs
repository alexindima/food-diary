using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Hydration.Application.Queries.ReadHydrationTimeBands;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationTimeBands;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Hydration.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class ReadHydrationTimeBandsTests {
    [Fact]
    public async Task Bands_BeginAtNineNoonThreeAndSix_AndKeepMissingDatesDistinct() {
        var owner = UserId.New();
        var date = new DateOnly(2026, 3, 8);
        var from = new DateTime(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc);
        DateTime to = from.AddHours(71).AddTicks(-1);
        const string zone = "America/New_York";
        IHydrationIntervalReadModelRepository repository = Substitute.For<IHydrationIntervalReadModelRepository>();
        using var cancellation = new CancellationTokenSource();
        repository.GetHourlyTotalsAsync(owner, from, to, zone, cancellation.Token).Returns([
            (date, 8, 100), (date, 9, 200), (date, 11, 125), (date, 12, 300),
            (date, 15, 400), (date, 18, 500), (date.AddDays(2), 0, 250),
        ]);

        IReadOnlyDictionary<DateOnly, IReadOnlyList<long>> result = await new ReadHydrationTimeBandsQueryHandler(repository)
            .Handle(new ReadHydrationTimeBandsQuery(owner, from, to, zone), cancellation.Token);

        Assert.Multiple(
            () => Assert.Equal([100L, 325, 300, 400, 500], result[date]),
            () => Assert.DoesNotContain(date.AddDays(1), result.Keys),
            () => Assert.Equal([250L, 0, 0, 0, 0], result[date.AddDays(2)]));
        await repository.Received(1).GetHourlyTotalsAsync(owner, from, to, zone, cancellation.Token);
    }
}
