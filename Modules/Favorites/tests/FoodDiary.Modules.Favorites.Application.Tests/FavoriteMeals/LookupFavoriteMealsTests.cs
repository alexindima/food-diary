using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.LookupFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.ReadMealFavoriteIds;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Testing;

namespace FoodDiary.Modules.Favorites.Application.Tests.FavoriteMeals;

[ExcludeFromCodeCoverage]
public sealed class LookupFavoriteMealsTests {
    [Fact]
    public async Task LookupReturnsOnlyRequestedMatchesForCurrentOwnerInOneReadAsync() {
        using var cancellation = new CancellationTokenSource();
        var owner = UserId.New();
        var meal = MealId.New();
        var missing = MealId.New();
        var favorite = FavoriteMealId.New();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(owner, cancellation.Token).Returns((Error?)null);
        IFavoriteMealReadModelRepository repository = Substitute.For<IFavoriteMealReadModelRepository>();
        repository.GetFavoriteIdsByMealIdsAsync(owner,
            Arg.Is<IReadOnlyCollection<MealId>>(ids => ids.Count == 2 && ids.Contains(meal) && ids.Contains(missing)), cancellation.Token)
            .Returns(new Dictionary<MealId, FavoriteMealId> { [meal] = favorite });
        var handler = new LookupFavoriteMealsQueryHandler(RequestTestSender.Create(new ReadMealFavoriteIdsQueryHandler(repository)), access);
        var query = new LookupFavoriteMealsQuery(owner.Value, [meal.Value, missing.Value, meal.Value]);

        IReadOnlyDictionary<Guid, Guid> result = ResultAssert.Success(await handler.Handle(query, cancellation.Token));
        Assert.Equal(new KeyValuePair<Guid, Guid>(meal.Value, favorite.Value), Assert.Single(result));
        Assert.Single(repository.ReceivedCalls());
    }

    [Fact]
    public async Task DeniedOwnerDoesNotReadFavoritesAsync() {
        var owner = UserId.New();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(owner, Arg.Any<CancellationToken>()).Returns(AuthenticationErrors.InvalidToken);
        IFavoriteMealReadModelRepository repository = Substitute.For<IFavoriteMealReadModelRepository>();
        var handler = new LookupFavoriteMealsQueryHandler(RequestTestSender.Create(new ReadMealFavoriteIdsQueryHandler(repository)), access);

        ResultAssert.Failure(await handler.Handle(new LookupFavoriteMealsQuery(owner.Value, [Guid.NewGuid()]), CancellationToken.None));
        Assert.Empty(repository.ReceivedCalls());
    }

    [Fact]
    public void LookupRejectsEmptyInvalidAndExcessiveIds() {
        var validator = new LookupFavoriteMealsQueryValidator();
        var user = Guid.NewGuid();
        Guid[] ids = [.. Enumerable.Range(0, 101).Select(_ => Guid.NewGuid())];
        Assert.Multiple(
            () => Assert.False(validator.Validate(new LookupFavoriteMealsQuery(user, [])).IsValid),
            () => Assert.False(validator.Validate(new LookupFavoriteMealsQuery(user, [Guid.Empty])).IsValid),
            () => Assert.False(validator.Validate(new LookupFavoriteMealsQuery(user, ids)).IsValid),
            () => Assert.True(validator.Validate(new LookupFavoriteMealsQuery(user, ids[..100])).IsValid));
    }
}
