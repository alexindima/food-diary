using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteMeals;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Favorites.Infrastructure.Persistence.FavoriteMeals;
using FoodDiary.Modules.Favorites.Infrastructure.Persistence.FavoriteProducts;
using FoodDiary.Modules.Favorites.Infrastructure.Persistence.FavoriteRecipes;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.ReadModel.Composition.Favorites;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class PersistenceRepositoryCoverageIntegrationTests {
    [RequiresDockerFact]
    public async Task FavoriteProduct_DistinguishesTrackedLookupsAndPersistsNameAndPortionUntilRemoval() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        Product product = CreateProduct(userId, "Rice");
        context.Products.Add(product);
        await context.SaveChangesAsync();

        var repository = new FavoriteProductRepository(context.FavoriteProducts, new FavoriteProductQuery(context));
        Assert.Empty(await repository.GetByProductIdsAsync(userId, []));
        FavoriteProduct favorite = await repository.AddAsync(FavoriteProduct.Create(userId, product.Id, "Rice", 120));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        Assert.NotNull(await repository.GetByIdAsync(favorite.Id, userId));
        Assert.Empty(context.ChangeTracker.Entries());
        FavoriteProduct? tracked = await repository.GetByIdAsync(favorite.Id, userId, asTracking: true);
        Assert.NotNull(tracked);
        Assert.Same(tracked, await repository.GetByIdAsync(favorite.Id, userId, asTracking: true));
        Assert.IsType<FavoriteProduct>(Assert.Single(context.ChangeTracker.Entries()).Entity);
        tracked.UpdateName("Brown rice");
        tracked.UpdatePreferredPortionAmount(150);
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        FavoriteProduct? saved = await repository.GetByProductIdAsync(product.Id, userId);
        Assert.NotNull(saved);
        Assert.Equal("Brown rice", saved.Name);
        Assert.Equal(150, saved.PreferredPortionAmount);
        Assert.True(await repository.ExistsByProductIdAsync(product.Id, userId));
        Assert.Single(await repository.GetAllAsync(userId));
        Assert.True((await repository.GetByProductIdsAsync(userId, [product.Id])).ContainsKey(product.Id));

        await repository.DeleteAsync(tracked);
        await context.SaveChangesAsync();

        Assert.Null(await repository.GetByProductIdAsync(product.Id, userId));
        Assert.False(await repository.ExistsByProductIdAsync(product.Id, userId));
    }

    [RequiresDockerFact]
    public async Task FavoriteRecipe_TracksOneInstanceAndPersistsRenamesUntilRemoval() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        var recipe = Recipe.Create(userId, "Pilaf", servings: 2, description: "Rice dish");
        context.Recipes.Add(recipe);
        await context.SaveChangesAsync();

        var repository = new FavoriteRecipeRepository(context.FavoriteRecipes, new FavoriteRecipeQuery(context));
        Assert.Empty(await repository.GetByRecipeIdsAsync(userId, []));
        FavoriteRecipe favorite = await repository.AddAsync(FavoriteRecipe.Create(userId, recipe.Id, "Dinner recipe"));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        FavoriteRecipe? tracked = await repository.GetByIdAsync(favorite.Id, userId, asTracking: true);
        Assert.NotNull(tracked);
        Assert.Same(tracked, await repository.GetByIdAsync(favorite.Id, userId, asTracking: true));
        Assert.IsType<FavoriteRecipe>(Assert.Single(context.ChangeTracker.Entries()).Entity);
        tracked.UpdateName("Weekend recipe");
        await context.SaveChangesAsync();

        Assert.Equal("Weekend recipe", (await repository.GetByRecipeIdAsync(recipe.Id, userId))?.Name);
        Assert.True(await repository.ExistsByRecipeIdAsync(recipe.Id, userId));
        Assert.Single(await repository.GetAllAsync(userId));
        Assert.True((await repository.GetByRecipeIdsAsync(userId, [recipe.Id])).ContainsKey(recipe.Id));

        await repository.DeleteAsync(tracked);
        await context.SaveChangesAsync();

        Assert.Null(await repository.GetByRecipeIdAsync(recipe.Id, userId));
        Assert.False(await repository.ExistsByRecipeIdAsync(recipe.Id, userId));
    }

    [RequiresDockerFact]
    public async Task FavoriteMeal_UpdatesNameAndRemovesTheMealFromFavorites() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        Product product = CreateProduct(userId, "Rice");
        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Dinner);
        meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(120));
        context.Products.Add(product);
        context.Meals.Add(meal);
        await context.SaveChangesAsync();

        var repository = new FavoriteMealRepository(context.FavoriteMeals, new FavoriteMealQuery(context));
        Assert.Empty(await repository.GetByMealIdsAsync(userId, []));
        FavoriteMeal favorite = await repository.AddAsync(FavoriteMeal.Create(userId, meal.Id, "Dinner meal"));
        await context.SaveChangesAsync();
        FavoriteMeal? untracked = await repository.GetByIdAsync(favorite.Id, userId);
        Assert.NotNull(untracked);
        FavoriteMeal? tracked = await repository.GetByIdAsync(favorite.Id, userId, asTracking: true);
        Assert.NotNull(tracked);
        tracked.UpdateName("Weekend dinner");
        await context.SaveChangesAsync();

        Assert.Equal("Weekend dinner", (await repository.GetByMealIdAsync(meal.Id, userId))?.Name);
        Assert.True(await repository.ExistsByMealIdAsync(meal.Id, userId));
        Assert.Single(await repository.GetAllAsync(userId));
        Assert.Single(await repository.GetAllReadModelsAsync(userId));
        Assert.True((await repository.GetByMealIdsAsync(userId, [meal.Id])).ContainsKey(meal.Id));
        Assert.True((await repository.GetFavoriteIdsByMealIdsAsync(userId, [meal.Id])).ContainsKey(meal.Id));
        Assert.Empty(await repository.GetFavoriteIdsByMealIdsAsync(userId, []));

        await repository.DeleteAsync(tracked);
        await context.SaveChangesAsync();

        Assert.Null(await repository.GetByMealIdAsync(meal.Id, userId));
        Assert.False(await repository.ExistsByMealIdAsync(meal.Id, userId));
    }
}
