using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMealPage;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.Tests.FavoriteMeals;

[ExcludeFromCodeCoverage]
public sealed class GetFavoriteMealPageTests {
    private sealed class TestSnapshot : IReadSnapshotExecutor {
        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);
    }

    [Fact]
    public async Task ResolvesOwnerAndForwardsPageSearchAndCancellationAsync() {
        var owner = UserId.New();
        using var cancellation = new CancellationTokenSource();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(owner, cancellation.Token).Returns((Error?)null);
        IFavoriteMealQuery repository = Substitute.For<IFavoriteMealQuery>();
        var item = new FavoriteMealReadModel(Guid.NewGuid(), Guid.NewGuid(), "Lunch", DateTime.UtcNow, DateTime.UtcNow, MealType: null, 500, 20, 10, 30, 1) {
            AiImageUrls = ["https://example.com/rice.jpg", "https://example.com/ai.jpg"],
            ItemImageUrls = ["https://example.com/rice.jpg"],
            ImageUrl = "https://example.com/meal.jpg",
            TotalFiber = 7.5,
            UnknownNutrients = ["fiberPerBase"],
            ItemNames = ["Rice"],
            AiItemNames = ["Rice", "Coffee"],
        };
        repository.GetPageReadModelsAsync(owner, 2, 10, "rice", cancellation.Token).Returns((new[] { item }, 23));
        IFavoriteMealSourceReadService sources = Substitute.For<IFavoriteMealSourceReadService>();
        sources.GetRevisionsAsync(owner, Arg.Is<IReadOnlyCollection<MealId>>(ids => ids.Single().Value == item.MealId), cancellation.Token)
            .Returns(new Dictionary<MealId, string> { [new MealId(item.MealId)] = "meal-version" });
        var handler = new GetFavoriteMealPageQueryHandler(repository, access, sources, new TestSnapshot());
        PagedResponse<FavoriteMealModel> result = ResultAssert.Success(await handler.Handle(new GetFavoriteMealPageQuery(owner.Value, 2, 10, " rice "), cancellation.Token));
        Assert.Multiple(
            () => Assert.Equal(new[] { "https://example.com/rice.jpg", "https://example.com/ai.jpg" }, result.Data.Single().ItemImageUrls),
            () => Assert.Equal("https://example.com/meal.jpg", result.Data.Single().ImageUrl),
            () => Assert.Equal(7.5, result.Data.Single().TotalFiber),
            () => Assert.Equal(item.UnknownNutrients, result.Data.Single().UnknownNutrients),
            () => Assert.Equal("meal-version", result.Data.Single().MealRevision),
            () => Assert.Equal(23, result.TotalItems),
            () => Assert.Equal(3, result.TotalPages),
            () => Assert.Equal(2, result.Page),
            () => Assert.Equal(new[] { "Rice", "Coffee" }, result.Data.Single().ItemNames));
        await access.Received(1).EnsureCanAccessAsync(owner, cancellation.Token);
        sources.GetRevisionsAsync(owner, Arg.Any<IReadOnlyCollection<MealId>>(), cancellation.Token)
            .Returns(new Dictionary<MealId, string>());
        ResultAssert.Failure(await handler.Handle(new GetFavoriteMealPageQuery(owner.Value, 2, 10, "rice"), cancellation.Token));
    }

    [Fact]
    public async Task DeniedOwnerDoesNotReadFavoritesAsync() {
        var owner = UserId.New();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(owner, Arg.Any<CancellationToken>()).Returns(AuthenticationErrors.InvalidToken);
        IFavoriteMealQuery repository = Substitute.For<IFavoriteMealQuery>();
        var handler = new GetFavoriteMealPageQueryHandler(repository, access,
            Substitute.For<IFavoriteMealSourceReadService>(), new TestSnapshot());
        ResultAssert.Failure(await handler.Handle(new GetFavoriteMealPageQuery(owner.Value), CancellationToken.None));
        Assert.Empty(repository.ReceivedCalls());
    }

    [Theory]
    [InlineData(0, 10, 0)]
    [InlineData(10001, 10, 0)]
    [InlineData(1, 0, 0)]
    [InlineData(1, 101, 0)]
    [InlineData(1, 10, 201)]
    public void RejectsUnboundedPagingAndSearch(int page, int limit, int searchLength) {
        var validator = new GetFavoriteMealPageQueryValidator();
        Assert.False(validator.Validate(new GetFavoriteMealPageQuery(Guid.NewGuid(), page, limit, new string('a', searchLength))).IsValid);
    }

    [Fact]
    public void AcceptsBoundedRequest() {
        Assert.True(new GetFavoriteMealPageQueryValidator().Validate(new GetFavoriteMealPageQuery(Guid.NewGuid(), 1, 10, "rice")).IsValid);
    }
}
