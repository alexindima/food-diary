using FoodDiary.Modules.Fasting.Application.Abstractions.Common;
using FoodDiary.Modules.Fasting.Application.Queries.ReadRecentCompletedFasts;
using FoodDiary.Modules.Fasting.Contracts.Queries.ReadRecentCompletedFasts;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class ReadRecentCompletedFastsQueryHandlerTests {
    [Fact]
    public async Task Handle_PreservesBoundariesAndRequestsOnlyThreeCompletedFastsAsync() {
        var from = new DateTime(2030, 8, 19, 21, 0, 0, DateTimeKind.Utc);
        var query = new ReadRecentCompletedFastsQuery(UserId.New(), from, from.AddDays(7).AddTicks(-1));
        using var cancellation = new CancellationTokenSource();
        IFastingOccurrenceReadModelRepository repository = Substitute.For<IFastingOccurrenceReadModelRepository>();
        repository.GetRecentCompletedFastsAsync(query.UserId, query.FromUtc, query.ToUtc, 3, cancellation.Token)
            .Returns([new CompletedFastReadModel(from.AddHours(-16), from)]);

        var handler = new ReadRecentCompletedFastsQueryHandler(repository);
        IReadOnlyList<CompletedFastModel> result = await handler.Handle(query, cancellation.Token);
        Assert.Equal(new CompletedFastModel(from.AddHours(-16), from), Assert.Single(result));
    }
}
