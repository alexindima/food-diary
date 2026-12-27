using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Testing;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.ReadFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.ReadMealFavoriteStatus;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.AddFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.RemoveFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Mappings;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.IsMealFavorite;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteMeals;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.Tests.FavoriteMeals;

[ExcludeFromCodeCoverage]
public class FavoriteMealsFeatureTests {
    [Fact]
    public async Task AddFavoriteMeal_WithNullUserId_ReturnsFailure() {
        var handler = new AddFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(), CreateMealReadService(meal: null), CreateCurrentUserAccessService(user: null));

        Result<FavoriteMealModel> result = await handler.Handle(
            new AddFavoriteMealCommand(UserId: null, Guid.NewGuid(), Name: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task AddFavoriteMeal_WhenUserNotFound_ReturnsFailure() {
        var handler = new AddFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(), CreateMealReadService(meal: null), CreateCurrentUserAccessService(user: null));

        Result<FavoriteMealModel> result = await handler.Handle(
            new AddFavoriteMealCommand(Guid.NewGuid(), Guid.NewGuid(), Name: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task AddFavoriteMeal_WithEmptyMealId_ReturnsValidationFailure() {
        var user = User.Create("favorite-empty-meal@example.com", "hash");
        var handler = new AddFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(),
            CreateMealReadService(meal: null),
            CreateCurrentUserAccessService(user));

        Result<FavoriteMealModel> result = await handler.Handle(
            new AddFavoriteMealCommand(user.Id.Value, Guid.Empty, Name: null),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("MealId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task AddFavoriteMeal_WhenMealNotFound_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var handler = new AddFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(), CreateMealReadService(meal: null), CreateCurrentUserAccessService(user));

        Result<FavoriteMealModel> result = await handler.Handle(
            new AddFavoriteMealCommand(user.Id.Value, Guid.Parse("12345678-1234-1234-1234-123456789abc"), Name: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Meal.NotFound", result.Error.Code),
            () => Assert.Equal("Meal with ID 12345678-1234-1234-1234-123456789abc was not found.", result.Error.Message),
            () => Assert.Equal(ErrorKind.NotFound, result.Error.Kind),
            () => Assert.Null(result.Error.Details));
    }

    [Fact]
    public async Task AddFavoriteMeal_WhenAlreadyExists_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow, MealType.Lunch);
        var existing = FavoriteMeal.Create(user.Id, meal.Id);
        IFavoriteMealRepository favRepo = CreateFavoriteMealRepository(existingByMealId: existing);

        var handler = new AddFavoriteMealCommandHandler(
            favRepo, CreateMealReadService(meal), CreateCurrentUserAccessService(user));

        Result<FavoriteMealModel> result = await handler.Handle(
            new AddFavoriteMealCommand(user.Id.Value, meal.Id.Value, Name: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("AlreadyExists", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task RemoveFavoriteMeal_WithNullUserId_ReturnsFailure() {
        var handler = new RemoveFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(), CreateCurrentUserAccessService(user: null));

        Result result = await handler.Handle(
            new RemoveFavoriteMealCommand(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task RemoveFavoriteMeal_WhenNotFound_ReturnsFailure() {
        var user = User.Create("user@example.com", "hash");
        var handler = new RemoveFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(), CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new RemoveFavoriteMealCommand(user.Id.Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task RemoveFavoriteMeal_WhenUserNotFound_ReturnsFailure() {
        var handler = new RemoveFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(),
            CreateCurrentUserAccessService(user: null));

        Result result = await handler.Handle(
            new RemoveFavoriteMealCommand(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task RemoveFavoriteMeal_WithEmptyFavoriteMealId_ReturnsValidationFailure() {
        var user = User.Create("favorite-empty-id@example.com", "hash");
        var handler = new RemoveFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(),
            CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new RemoveFavoriteMealCommand(user.Id.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("FavoriteMealId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RemoveFavoriteMeal_WhenExists_Succeeds() {
        var user = User.Create("user@example.com", "hash");
        var favorite = FavoriteMeal.Create(user.Id, MealId.New());
        IFavoriteMealRepository favRepo = CreateFavoriteMealRepository(existingById: favorite);

        var handler = new RemoveFavoriteMealCommandHandler(favRepo, CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new RemoveFavoriteMealCommand(user.Id.Value, favorite.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        await favRepo.Received(1).DeleteAsync(favorite, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task IsMealFavorite_WhenFavoriteExists_ReturnsTrue() {
        var user = User.Create("user@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow, MealType.Dinner);
        var favorite = FavoriteMeal.Create(user.Id, meal.Id);
        var handler = new IsMealFavoriteQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository(existingByMealId: favorite)),
            CreateCurrentUserAccessService(user));

        Result<bool> result = await handler.Handle(
            new IsMealFavoriteQuery(user.Id.Value, meal.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value);
    }

    [Fact]
    public async Task IsMealFavorite_WhenFavoriteIsMissing_ReturnsFalse() {
        var user = User.Create("user@example.com", "hash");
        var handler = new IsMealFavoriteQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository()),
            CreateCurrentUserAccessService(user));

        Result<bool> result = await handler.Handle(
            new IsMealFavoriteQuery(user.Id.Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value);
    }

    [Fact]
    public async Task IsMealFavorite_WhenUserNotFound_ReturnsFailure() {
        var handler = new IsMealFavoriteQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository()),
            CreateCurrentUserAccessService(user: null));

        Result<bool> result = await handler.Handle(
            new IsMealFavoriteQuery(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task IsMealFavorite_WithNullUserId_ReturnsFailure() {
        var handler = new IsMealFavoriteQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository()),
            CreateCurrentUserAccessService(user: null));

        Result<bool> result = await handler.Handle(
            new IsMealFavoriteQuery(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task IsMealFavorite_WithEmptyMealId_ReturnsValidationFailure() {
        var user = User.Create("favorite-empty-meal-query@example.com", "hash");
        var handler = new IsMealFavoriteQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository()),
            CreateCurrentUserAccessService(user));

        Result<bool> result = await handler.Handle(
            new IsMealFavoriteQuery(user.Id.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("MealId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetFavoriteMeals_WhenUserCanAccess_ReturnsMappedMeals() {
        var user = User.Create("user@example.com", "hash");
        var meal = Meal.Create(user.Id, new DateTime(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        meal.ApplyNutrition(new MealNutritionUpdate(
            TotalCalories: 450,
            TotalProteins: 35,
            TotalFats: 12,
            TotalCarbs: 42,
            TotalFiber: 7,
            TotalAlcohol: 0,
            IsAutoCalculated: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null));
        meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        var favorite = FavoriteMeal.Create(user.Id, meal.Id, "  Work lunch  ");
        var handler = new GetFavoriteMealsQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository(favorites: [favorite], meal: meal)),
            CreateCurrentUserAccessService(user));

        Result<IReadOnlyList<FavoriteMealModel>> result = await handler.Handle(new GetFavoriteMealsQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        FavoriteMealModel model = Assert.Single(result.Value);
        Assert.Equal(favorite.Id.Value, model.Id);
        Assert.Equal(meal.Id.Value, model.MealId);
        Assert.Equal("Work lunch", model.Name);
        Assert.Equal(meal.Date, model.MealDate);
        Assert.Equal("Lunch", model.MealType);
        Assert.Equal(450, model.TotalCalories);
        Assert.Equal(35, model.TotalProteins);
        Assert.Equal(12, model.TotalFats);
        Assert.Equal(42, model.TotalCarbs);
        Assert.Equal(1, model.ItemCount);
    }

    [Fact]
    public async Task AddFavoriteMeal_WhenMealExists_ReturnsFavoriteMappedThroughMealNavigation() {
        var user = User.Create("favorite-add-success@example.com", "hash");
        var meal = Meal.Create(user.Id, new DateTime(2026, 5, 1, 12, 0, 0, DateTimeKind.Utc), MealType.Dinner);
        meal.ApplyNutrition(new MealNutritionUpdate(
            TotalCalories: 500,
            TotalProteins: 35,
            TotalFats: 18,
            TotalCarbs: 44,
            TotalFiber: 6,
            TotalAlcohol: 0,
            IsAutoCalculated: false,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null));
        meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        var handler = new AddFavoriteMealCommandHandler(
            CreateFavoriteMealRepository(),
            CreateMealReadService(meal),
            CreateCurrentUserAccessService(user));

        Result<FavoriteMealModel> result = await handler.Handle(
            new AddFavoriteMealCommand(user.Id.Value, meal.Id.Value, "Dinner copy"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(meal.Id.Value, result.Value.MealId),
            () => Assert.Equal("Dinner copy", result.Value.Name),
            () => Assert.Equal("Dinner", result.Value.MealType),
            () => Assert.Equal(500, result.Value.TotalCalories),
            () => Assert.Equal(1, result.Value.ItemCount));
    }

    [Fact]
    public void FavoriteMealMappings_ToModel_UsesExplicitMealSource() {
        var user = User.Create("favorite-navigation@example.com", "hash");
        var meal = Meal.Create(user.Id, new DateTime(2026, 5, 2, 8, 0, 0, DateTimeKind.Utc), MealType.Breakfast);
        meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        var favorite = FavoriteMeal.Create(user.Id, meal.Id, "Morning");

        FavoriteMealModel model = favorite.ToModel(ToFavoriteMealSourceModel(meal));

        Assert.Equal(favorite.Id.Value, model.Id);
        Assert.Equal(meal.Id.Value, model.MealId);
        Assert.Equal("Morning", model.Name);
        Assert.Equal("Breakfast", model.MealType);
        Assert.Equal(1, model.ItemCount);
    }

    [Fact]
    public async Task GetFavoriteMeals_WhenUserIsMissing_ReturnsFailure() {
        var handler = new GetFavoriteMealsQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository()),
            CreateCurrentUserAccessService(user: null));

        Result<IReadOnlyList<FavoriteMealModel>> result = await handler.Handle(new GetFavoriteMealsQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetFavoriteMeals_WithNullUserId_ReturnsFailure() {
        var handler = new GetFavoriteMealsQueryHandler(
            CreateFavoriteMealReadService(CreateFavoriteMealRepository()),
            CreateCurrentUserAccessService(user: null));

        Result<IReadOnlyList<FavoriteMealModel>> result = await handler.Handle(new GetFavoriteMealsQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    private static ISender CreateFavoriteMealReadService(IFavoriteMealRepository favoriteMealRepository) =>
        RequestTestSender.Create(new ReadFavoriteMealsQueryHandler(favoriteMealRepository), new ReadMealFavoriteStatusQueryHandler(favoriteMealRepository));
    private static IFavoriteMealRepository CreateFavoriteMealRepository(
        FavoriteMeal? existingByMealId = null,
        FavoriteMeal? existingById = null,
        IReadOnlyList<FavoriteMeal>? favorites = null, Meal? meal = null) {
        IFavoriteMealRepository repository = Substitute.For<IFavoriteMealRepository>();
        ((IFavoriteMealWriteRepository)repository)
            .GetByMealIdAsync(Arg.Any<MealId>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(existingByMealId));
        ((IFavoriteMealReadModelRepository)repository)
            .ExistsByMealIdAsync(Arg.Any<MealId>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                MealId mealId = call.Arg<MealId>();
                UserId userId = call.Arg<UserId>();
                return Task.FromResult(existingByMealId is not null &&
                    existingByMealId.MealId == mealId &&
                    existingByMealId.UserId == userId);
            });
        ((IFavoriteMealWriteRepository)repository)
            .GetByIdAsync(Arg.Any<FavoriteMealId>(), Arg.Any<UserId>(), Arg.Any<bool>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(existingById));
        repository
            .GetByMealIdsAsync(Arg.Any<UserId>(), Arg.Any<IReadOnlyCollection<MealId>>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                IReadOnlyDictionary<MealId, FavoriteMeal> result = existingByMealId is null
                    ? []
                    : new Dictionary<MealId, FavoriteMeal> { [existingByMealId.MealId] = existingByMealId };

                return Task.FromResult(result);
            });
        repository
            .AddAsync(Arg.Any<FavoriteMeal>(), Arg.Any<CancellationToken>())
            .Returns(call => Task.FromResult(call.Arg<FavoriteMeal>()!));
        repository
            .DeleteAsync(Arg.Any<FavoriteMeal>(), Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask);
        repository
            .GetAllAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(favorites ?? []));
        repository
            .GetAllReadModelsAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(_ => Task.FromResult<IReadOnlyList<FavoriteMealReadModel>>([
                .. (favorites ?? []).Select(favorite => new FavoriteMealReadModel(
                    favorite.Id.Value,
                    favorite.MealId.Value,
                    favorite.Name,
                    favorite.CreatedAtUtc,
                    meal!.Date,
                    meal!.MealType?.ToString(),
                    meal!.TotalCalories,
                    meal!.TotalProteins,
                    meal!.TotalFats,
                    meal!.TotalCarbs,
                    meal!.Items.Count)),
            ]));
        return repository;
    }

    private static IFavoriteMealSourceReadService CreateMealReadService(Meal? meal) {
        IFavoriteMealSourceReadService service = Substitute.For<IFavoriteMealSourceReadService>();
        service
            .GetAccessibleAsync(Arg.Any<UserId>(), Arg.Any<MealId>(), Arg.Any<CancellationToken>())
            .Returns(call => Task.FromResult(meal is null ? Result.Failure<FavoriteMealSourceModel>(new Error("Meal.NotFound", $"Meal with ID {call.Arg<MealId>().Value} was not found.", Kind: ErrorKind.NotFound)) : Result.Success(ToFavoriteMealSourceModel(meal))));
        return service;
    }

    private static FavoriteMealSourceModel ToFavoriteMealSourceModel(Meal meal) =>
        new(
            meal.Date,
            meal.MealType?.ToString(),
            meal.TotalCalories,
            meal.TotalProteins,
            meal.TotalFats,
            meal.TotalCarbs,
            meal.Items.Count);

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User? user) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<Error?>(user is null ? AuthenticationErrors.InvalidToken : null));
        return service;
    }

}
