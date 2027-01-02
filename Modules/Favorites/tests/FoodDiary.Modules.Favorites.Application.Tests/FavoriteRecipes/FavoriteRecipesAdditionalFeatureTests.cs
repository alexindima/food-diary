using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Testing;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.ReadFavoriteRecipes;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.ReadRecipeFavoriteStatus;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Queries.ReadRecipeFavoriteStatus;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.AddFavoriteRecipe;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.UpdateFavoriteRecipe;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.LookupFavoriteRecipes;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Commands.RemoveFavoriteRecipe;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.GetFavoriteRecipes;
using FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Queries.IsRecipeFavorite;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.Tests.FavoriteRecipes;

[ExcludeFromCodeCoverage]
public sealed class FavoriteRecipesAdditionalFeatureTests {
    [Fact]
    public async Task PreferredServings_CreateReplaceAndClearKeepTheAliasAndCurrentNutritionAsync() {
        var owner = UserId.New();
        Recipe recipe = CreateRecipe(owner, "Rice");
        var repository = new InMemoryFavoriteRecipeRepository(recipe);
        IFavoriteRecipeSourceReadService sources = Substitute.For<IFavoriteRecipeSourceReadService>();
        var source = new FavoriteRecipeSourceModel("Rice", ImageUrl: null, 300, ManualCalories: null, 2, 15, 5, 1) {
            TotalProteins = 20,
            TotalFats = 7,
            TotalCarbs = 30,
            TotalFiber = 4,
            TotalAlcohol = 2,
            UnknownNutrients = ["Fiber"],
            CookedWeightGrams = 350,
            ServingRevision = "v1",
        };
        sources.GetAccessibleAsync(recipe.Id, owner, Arg.Any<CancellationToken>()).Returns(Result.Success(source));
        var add = new AddFavoriteRecipeCommandHandler(repository, sources, CreateCurrentUserAccessService());
        var command = new AddFavoriteRecipeCommand(owner.Value, recipe.Id.Value, "Alias", 1.25, "v1");
        ResultAssert.Failure(await add.Handle(command with { ExpectedServingRevision = "stale" }, CancellationToken.None));
        Assert.Null(repository.AddedFavorite);
        FavoriteRecipeModel added = ResultAssert.Success(await add.Handle(command, CancellationToken.None));
        Assert.Equal(1.25, added.PreferredServings);
        Assert.Equal(20, added.TotalProteins);
        Assert.Equal(7, added.TotalFats);
        Assert.Equal(30, added.TotalCarbs);
        Assert.Equal(4, added.TotalFiber);
        Assert.Equal(2, added.TotalAlcohol);
        Assert.Equal(350, added.CookedWeightGrams);
        Assert.Equal("Fiber", Assert.Single(added.UnknownNutrients));

        var edit = new UpdateFavoriteRecipeCommandHandler(repository, sources, CreateCurrentUserAccessService());
        var change = new UpdateFavoriteRecipeCommand(owner.Value, added.Id, 0.75, "v1");
        ResultAssert.Failure(await edit.Handle(change with { UserId = Guid.NewGuid() }, CancellationToken.None));
        ResultAssert.Failure(await edit.Handle(change with { ExpectedServingRevision = null }, CancellationToken.None));
        ResultAssert.Failure(await edit.Handle(change with { PreferredServings = 0 }, CancellationToken.None));
        Assert.Equal(1.25, repository.AddedFavorite!.PreferredServings);
        FavoriteRecipeModel updated = ResultAssert.Success(await edit.Handle(change, CancellationToken.None));
        Assert.Equal(0.75, updated.PreferredServings);
        Assert.Equal("Alias", updated.Name);
        sources.GetAccessibleAsync(recipe.Id, owner, Arg.Any<CancellationToken>()).Returns(Result.Success(source with { ServingRevision = "v2" }));
        UpdateFavoriteRecipeCommand clear = change with { PreferredServings = null };
        Result<FavoriteRecipeModel> stale = await edit.Handle(clear, CancellationToken.None);
        Assert.Equal(ErrorKind.Conflict, stale.Error.Kind);
        Assert.Equal(0.75, repository.AddedFavorite.PreferredServings);
        FavoriteRecipeModel cleared = ResultAssert.Success(await edit.Handle(clear with { ExpectedServingRevision = "v2" }, CancellationToken.None));
        Assert.Null(cleared.PreferredServings);
        Assert.Null(repository.AddedFavorite.PreferredServingRevision);
        Assert.Equal("v2", cleared.ServingRevision);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(1000001)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void PreferredServings_RejectsInvalidCount(double servings) {
        var add = new AddFavoriteRecipeCommand(Guid.NewGuid(), Guid.NewGuid(), Name: null, servings, "v1");
        var edit = new UpdateFavoriteRecipeCommand(add.UserId, Guid.NewGuid(), servings, "v1");
        Assert.False(new AddFavoriteRecipeCommandValidator().Validate(add).IsValid);
        Assert.False(new UpdateFavoriteRecipeCommandValidator().Validate(edit).IsValid);
    }

    [Fact]
    public async Task Lookup_BoundsRequestsAndReadsDistinctOwnerLinksOnlyAsync() {
        var owner = UserId.New();
        var recipe = RecipeId.New();
        var query = new LookupFavoriteRecipesQuery(owner.Value, [recipe.Value, recipe.Value]);
        var validator = new LookupFavoriteRecipesQueryValidator();
        Assert.True((await validator.ValidateAsync(query)).IsValid);
        Assert.False((await validator.ValidateAsync(query with { RecipeIds = [] })).IsValid);
        Assert.False((await validator.ValidateAsync(query with { RecipeIds = [Guid.Empty] })).IsValid);
        Assert.False((await validator.ValidateAsync(query with { RecipeIds = Enumerable.Repeat(recipe.Value, 101).ToArray() })).IsValid);
        IFavoriteRecipeQuery repository = Substitute.For<IFavoriteRecipeQuery>();
        var link = new FavoriteRecipeLinkReadModel(Guid.NewGuid(), recipe.Value, 0.25, "v1");
        repository.GetLinksAsync(owner, Arg.Is<IReadOnlyCollection<RecipeId>>(ids => ids.Single() == recipe),
            Arg.Any<CancellationToken>()).Returns(new[] { link });
        var lookup = new LookupFavoriteRecipesQueryHandler(repository, CreateCurrentUserAccessService());
        FavoriteRecipeLinkModel result = Assert.Single(ResultAssert.Success(await lookup.Handle(query, CancellationToken.None)));
        Assert.Equal(link.Id, result.Id);
        Assert.Equal(recipe.Value, result.RecipeId);
        Assert.Single(repository.ReceivedCalls());
    }

    [Fact]
    public async Task AddFavoriteRecipe_WithAccessibleRecipe_PersistsAndReturnsModel() {
        var user = User.Create("favorite-recipe@example.com", "hash");
        Recipe recipe = CreateRecipe(user.Id, "Tomato Soup");
        var favoriteRepository = new InMemoryFavoriteRecipeRepository(recipe);
        var handler = new AddFavoriteRecipeCommandHandler(
            favoriteRepository,
            CreateRecipeAccessService(recipe),
            CreateCurrentUserAccessService());

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(user.Id.Value, recipe.Id.Value, "Dinner"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(favoriteRepository.AddedFavorite);
        Assert.Equal(recipe.Id.Value, result.Value.RecipeId);
        Assert.Equal("Tomato Soup", result.Value.RecipeName);
        Assert.Equal("Dinner", result.Value.Name);
    }

    [Fact]
    public async Task AddFavoriteRecipe_WhenRecipeMissing_ReturnsNotFound() {
        var user = User.Create("missing-favorite-recipe@example.com", "hash");
        var handler = new AddFavoriteRecipeCommandHandler(
            new InMemoryFavoriteRecipeRepository(),
            CreateRecipeAccessService(recipe: null),
            CreateCurrentUserAccessService());

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(user.Id.Value, Guid.NewGuid(), "Missing"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Recipe.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteRecipe_WhenAlreadyExists_ReturnsFailure() {
        var user = User.Create("duplicate-favorite-recipe@example.com", "hash");
        Recipe recipe = CreateRecipe(user.Id, "Soup");
        var existing = FavoriteRecipe.Create(user.Id, recipe.Id, "Existing");
        var handler = new AddFavoriteRecipeCommandHandler(
            new InMemoryFavoriteRecipeRepository(recipe, [existing]),
            CreateRecipeAccessService(recipe),
            CreateCurrentUserAccessService());

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(user.Id.Value, recipe.Id.Value, "Again"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("FavoriteRecipe.AlreadyExists", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteRecipe_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new AddFavoriteRecipeCommandHandler(
            new InMemoryFavoriteRecipeRepository(),
            CreateRecipeAccessService(recipe: null),
            CreateCurrentUserAccessService());

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(Guid.Empty, Guid.NewGuid(), "Invalid"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteRecipe_WhenUserDeleted_ReturnsAccessFailure() {
        var user = User.Create("deleted-add-favorite-recipe@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        Recipe recipe = CreateRecipe(user.Id, "Deleted User Soup");
        var handler = new AddFavoriteRecipeCommandHandler(
            new InMemoryFavoriteRecipeRepository(recipe),
            CreateRecipeAccessService(recipe),
            CreateCurrentUserAccessService(UserAuthenticationErrors.AccountDeleted));

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(user.Id.Value, recipe.Id.Value, "Dinner"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteRecipe_WhenUserMissing_ReturnsInvalidToken() {
        Recipe recipe = CreateRecipe(UserId.New(), "Missing User Soup");
        var handler = new AddFavoriteRecipeCommandHandler(
            new InMemoryFavoriteRecipeRepository(recipe),
            CreateRecipeAccessService(recipe),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(Guid.NewGuid(), recipe.Id.Value, "Dinner"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteRecipe_WithEmptyRecipeId_ReturnsValidationFailure() {
        var user = User.Create("empty-recipe-id@example.com", "hash");
        var handler = new AddFavoriteRecipeCommandHandler(
            new InMemoryFavoriteRecipeRepository(),
            CreateRecipeAccessService(recipe: null),
            CreateCurrentUserAccessService());

        Result<FavoriteRecipeModel> result = await handler.Handle(
            new AddFavoriteRecipeCommand(user.Id.Value, Guid.Empty, "Invalid"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("RecipeId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetFavoriteRecipes_ReturnsMappedFavorites() {
        var user = User.Create("get-favorite-recipes@example.com", "hash");
        Recipe recipe = CreateRecipe(user.Id, "Chicken Soup");
        var favorite = FavoriteRecipe.Create(user.Id, recipe.Id, "Lunch");
        var handler = new GetFavoriteRecipesQueryHandler(RequestTestSender.Create(new ReadFavoriteRecipesQueryHandler(
            new InMemoryFavoriteRecipeRepository(recipe, [favorite]))),
            CreateCurrentUserAccessService());

        Result<IReadOnlyList<FavoriteRecipeModel>> result = await handler.Handle(new GetFavoriteRecipesQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(result.Value);
        Assert.Equal("Chicken Soup", result.Value[0].RecipeName);
    }

    [Fact]
    public async Task GetFavoriteRecipes_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetFavoriteRecipesQueryHandler(RequestTestSender.Create(new ReadFavoriteRecipesQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService());

        Result<IReadOnlyList<FavoriteRecipeModel>> result = await handler.Handle(new GetFavoriteRecipesQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetFavoriteRecipes_WhenUserDeleted_ReturnsAccessFailure() {
        var user = User.Create("deleted-get-favorite-recipes@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetFavoriteRecipesQueryHandler(RequestTestSender.Create(new ReadFavoriteRecipesQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService(UserAuthenticationErrors.AccountDeleted));

        Result<IReadOnlyList<FavoriteRecipeModel>> result = await handler.Handle(new GetFavoriteRecipesQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetFavoriteRecipes_WhenUserMissing_ReturnsInvalidToken() {
        var handler = new GetFavoriteRecipesQueryHandler(RequestTestSender.Create(new ReadFavoriteRecipesQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result<IReadOnlyList<FavoriteRecipeModel>> result = await handler.Handle(new GetFavoriteRecipesQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task IsRecipeFavorite_ReturnsFalseWhenFavoriteMissing() {
        var user = User.Create("is-favorite-recipe@example.com", "hash");
        var handler = new IsRecipeFavoriteQueryHandler(RequestTestSender.Create(new ReadRecipeFavoriteStatusQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService());

        Result<bool> result = await handler.Handle(
            new IsRecipeFavoriteQuery(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value);
    }

    [Fact]
    public async Task IsRecipeFavorite_WhenUserDeleted_ReturnsAccessFailure() {
        var user = User.Create("deleted-is-favorite-recipe@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new IsRecipeFavoriteQueryHandler(RequestTestSender.Create(new ReadRecipeFavoriteStatusQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService(UserAuthenticationErrors.AccountDeleted));

        Result<bool> result = await handler.Handle(
            new IsRecipeFavoriteQuery(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task IsRecipeFavorite_WhenUserMissing_ReturnsInvalidToken() {
        var handler = new IsRecipeFavoriteQueryHandler(RequestTestSender.Create(new ReadRecipeFavoriteStatusQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result<bool> result = await handler.Handle(
            new IsRecipeFavoriteQuery(Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task IsRecipeFavorite_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new IsRecipeFavoriteQueryHandler(RequestTestSender.Create(new ReadRecipeFavoriteStatusQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService());

        Result<bool> result = await handler.Handle(
            new IsRecipeFavoriteQuery(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task IsRecipeFavorite_WithEmptyRecipeId_ReturnsValidationFailure() {
        var user = User.Create("is-empty-recipe-id@example.com", "hash");
        var handler = new IsRecipeFavoriteQueryHandler(RequestTestSender.Create(new ReadRecipeFavoriteStatusQueryHandler(
            new InMemoryFavoriteRecipeRepository())),
            CreateCurrentUserAccessService());

        Result<bool> result = await handler.Handle(
            new IsRecipeFavoriteQuery(user.Id.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("RecipeId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RemoveFavoriteRecipe_DeletesExistingFavorite() {
        var user = User.Create("remove-favorite-recipe@example.com", "hash");
        Recipe recipe = CreateRecipe(user.Id, "Pear Tart");
        var favorite = FavoriteRecipe.Create(user.Id, recipe.Id, "Dessert");
        var repository = new InMemoryFavoriteRecipeRepository(recipe, [favorite]);
        var handler = new RemoveFavoriteRecipeCommandHandler(repository, CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new RemoveFavoriteRecipeCommand(user.Id.Value, favorite.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteRecipe_WhenFavoriteMissing_ReturnsNotFound() {
        var user = User.Create("missing-remove-favorite-recipe@example.com", "hash");
        var repository = new InMemoryFavoriteRecipeRepository();
        var handler = new RemoveFavoriteRecipeCommandHandler(repository, CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new RemoveFavoriteRecipeCommand(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("FavoriteRecipe.NotFound", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteRecipe_WithEmptyUserId_ReturnsInvalidToken() {
        var repository = new InMemoryFavoriteRecipeRepository();
        var handler = new RemoveFavoriteRecipeCommandHandler(
            repository,
            CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new RemoveFavoriteRecipeCommand(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteRecipe_WithEmptyFavoriteRecipeId_ReturnsValidationFailure() {
        var user = User.Create("remove-empty-favorite-recipe-id@example.com", "hash");
        var repository = new InMemoryFavoriteRecipeRepository();
        var handler = new RemoveFavoriteRecipeCommandHandler(
            repository,
            CreateCurrentUserAccessService());

        Result result = await handler.Handle(
            new RemoveFavoriteRecipeCommand(user.Id.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("FavoriteRecipeId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteRecipe_WhenUserDeleted_ReturnsAccessFailure() {
        var user = User.Create("deleted-remove-favorite-recipe@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        Recipe recipe = CreateRecipe(user.Id, "Deleted User Tart");
        var favorite = FavoriteRecipe.Create(user.Id, recipe.Id, "Dessert");
        var repository = new InMemoryFavoriteRecipeRepository(recipe, [favorite]);
        var handler = new RemoveFavoriteRecipeCommandHandler(repository, CreateCurrentUserAccessService(UserAuthenticationErrors.AccountDeleted));

        Result result = await handler.Handle(
            new RemoveFavoriteRecipeCommand(user.Id.Value, favorite.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteRecipe_WhenUserMissing_ReturnsInvalidToken() {
        var userId = Guid.NewGuid();
        Recipe recipe = CreateRecipe(new UserId(userId), "Missing User Tart");
        var favorite = FavoriteRecipe.Create(new UserId(userId), recipe.Id, "Dessert");
        var repository = new InMemoryFavoriteRecipeRepository(recipe, [favorite]);
        var handler = new RemoveFavoriteRecipeCommandHandler(repository, CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken));

        Result result = await handler.Handle(
            new RemoveFavoriteRecipeCommand(userId, favorite.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task FavoriteRecipeReadService_ExistsByRecipeIdAsync_DelegatesToReadRepository() {
        var userId = UserId.New();
        Recipe recipe = CreateRecipe(userId, "Favorite Read Soup");
        var favorite = FavoriteRecipe.Create(userId, recipe.Id, "Lunch");
        var repository = new InMemoryFavoriteRecipeRepository(recipe, [favorite]);
        ISender service = RequestTestSender.Create(new ReadFavoriteRecipesQueryHandler(repository), new ReadRecipeFavoriteStatusQueryHandler(repository));

        bool exists = await service.Send(new ReadRecipeFavoriteStatusQuery(recipe.Id, userId), CancellationToken.None);

        Assert.True(exists);
    }

    private static Recipe CreateRecipe(UserId userId, string name) {
        var recipe = Recipe.Create(userId, name, servings: 2, prepTime: 10, cookTime: 20, visibility: Visibility.Private);
        recipe.AddStep(1, "Cook");
        return recipe;
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryFavoriteRecipeRepository(
        Recipe? recipe = null,
        IReadOnlyList<FavoriteRecipe>? favorites = null) : IFavoriteRecipeRepository, IFavoriteRecipeReadModelRepository {
        private readonly List<FavoriteRecipe> _favorites = favorites?.ToList() ?? [];
        public FavoriteRecipe? AddedFavorite { get; private set; }
        public bool DeleteCalled { get; private set; }

        public Task<FavoriteRecipe> AddAsync(FavoriteRecipe favorite, CancellationToken cancellationToken = default) {
            AddedFavorite = favorite;
            _favorites.Add(favorite);
            return Task.FromResult(favorite);
        }

        public Task DeleteAsync(FavoriteRecipe favorite, CancellationToken cancellationToken = default) {
            DeleteCalled = true;
            _favorites.Remove(favorite);
            return Task.CompletedTask;
        }

        public Task<FavoriteRecipe?> GetByIdAsync(
            FavoriteRecipeId id,
            UserId userId,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_favorites.FirstOrDefault(f => f.Id == id && f.UserId == userId));

        public Task<FavoriteRecipe?> GetByRecipeIdAsync(
            RecipeId recipeId,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_favorites.FirstOrDefault(f => f.RecipeId == recipeId && f.UserId == userId));

        public Task<bool> ExistsByRecipeIdAsync(
            RecipeId recipeId,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_favorites.Any(f => f.RecipeId == recipeId && f.UserId == userId));

        public Task<IReadOnlyList<FavoriteRecipe>> GetAllAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteRecipe>>(_favorites.Where(f => f.UserId == userId).ToList());

        public Task<IReadOnlyList<FavoriteRecipeReadModel>> GetAllReadModelsAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteRecipeReadModel>>([.. _favorites.Where(f => f.UserId == userId).Select(ToReadModel)]);

        public Task<IReadOnlyDictionary<RecipeId, FavoriteRecipe>> GetByRecipeIdsAsync(
            UserId userId,
            IReadOnlyCollection<RecipeId> recipeIds,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<RecipeId, FavoriteRecipe>>(
                _favorites.Where(f => f.UserId == userId && recipeIds.Contains(f.RecipeId)).ToDictionary(f => f.RecipeId));

        private FavoriteRecipeReadModel ToReadModel(FavoriteRecipe favorite) =>
            new(
                favorite.Id.Value,
                favorite.RecipeId.Value,
                favorite.Name,
                favorite.CreatedAtUtc,
                recipe!.Name,
                recipe!.ImageUrl,
                recipe!.TotalCalories ?? recipe!.ManualCalories,
                recipe!.Servings,
                recipe!.PrepTime,
                recipe!.CookTime,
                recipe!.Steps.Sum(step => step.Ingredients.Count));

    }

    private static IFavoriteRecipeSourceReadService CreateRecipeAccessService(Recipe? recipe) {
        IFavoriteRecipeSourceReadService service = Substitute.For<IFavoriteRecipeSourceReadService>();
        service.GetAccessibleAsync(Arg.Any<RecipeId>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                RecipeId id = call.Arg<RecipeId>();
                return Task.FromResult(recipe is not null && recipe.Id == id
                    ? Result.Success(TestRecipeOverview.From(recipe, call.Arg<UserId>()))
                    : Result.Failure<FavoriteRecipeSourceModel>(RecipeErrors.NotFound(id.Value)));
            });
        return service;
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(Error? error = null) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(error));
        return service;
    }

}
