using System.Data;
using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Commands.AddFavoriteMeal;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMealPage;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.GetFavoriteMeals;
using FoodDiary.Modules.Favorites.Application.FavoriteMeals.Queries.LookupFavoriteMeals;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Models;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.AddFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.RemoveFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.GetFavoriteProductPage;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Application.Queries.GetMealById;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;
using FoodDiary.Modules.Meals.Application.Queries.GetMealsOverview;
using FoodDiary.Modules.Meals.Application.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Queries.GetMeals;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipeById;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class MealSnapshotConcurrencyTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task CatalogChangesBetweenSplitReads_NeverCombinesVersionsAsync(bool withKey, bool shoppingList) {
        var race = new AfterFirstRead("MealPlans");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"plan-{Guid.NewGuid():N}@example.com", "test");
        var recipe = Recipe.Create(user.Id, "Published", 1, visibility: Visibility.Public);
        recipe.AddStep(1, "Mix").AddTextIngredient("Salt", "to taste");
        var nextRecipe = Recipe.Create(user.Id, "Updated", 1, visibility: Visibility.Public);
        nextRecipe.AddStep(1, "Mix").AddTextIngredient("Pepper", "a pinch");
        var plan = MealPlan.CreateCurated("Original", description: null, DietType.Balanced, 1, 2000);
        plan.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, 1);
        db.AddRange(user, recipe, nextRecipe, plan);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        Result<MealPlanModel> opened = await writer.ServiceProvider.GetRequiredService<ISender>()
            .Send(new GetCatalogMealPlanQuery(plan.Id.Value), CancellationToken.None);
        Assert.True(opened.IsSuccess, opened.Error.Message);
        race.Edit = async token => {
            var replacement = new SaveCatalogMealPlanCommand(plan.Id.Value, "Revised", Description: null, "Balanced", 1, 2000, IsPublished: true,
                [new CatalogDayInput(1, [new CatalogMealInput("Breakfast", nextRecipe.Id.Value, 1)])]) {
                ExpectedRevision = opened.Value.Revision,
            };
            SaveCatalogMealPlanCommand change = withKey ? replacement : replacement with { IsPublished = false, Days = [] };
            Result<MealPlanModel> result = await writer.ServiceProvider.GetRequiredService<ISender>().Send(change, token);
            Assert.True(result.IsSuccess, result.Error.Message);
        };
        AtomicOperation? operation = withKey
            ? new AtomicOperation(user.Id.Value, $"{user.Id.Value:N}{plan.Id.Value:N}", new string('b', 64), TimeSpan.FromDays(1))
            : null;
        (Guid Id, string Name)? created = await CreateAsync();
        Assert.True(race.Edited);
        Assert.Equal(IsolationLevel.Serializable, race.Isolation);
        if (created is null) {
            // A serialization retry can observe the now-hidden plan. In that case nothing may be saved.
            Assert.False(withKey);
            Assert.False(await db.ShoppingLists.AnyAsync(list => list.UserId == user.Id));
            Assert.False(await db.MealPlans.AnyAsync(p => p.UserId == user.Id));
            return;
        }

        if (withKey) {
            Assert.Equal(created, await CreateAsync());
        }
        (Guid id, string name) = created.Value;
        if (shoppingList) {
            ShoppingList saved = await db.ShoppingLists.AsNoTracking().Include(list => list.Items).SingleAsync(list => list.UserId == user.Id);
            Assert.Equal(id, saved.Id.Value);
            Assert.Equal(name, saved.Name);
            Assert.Equal(string.Equals(name, "Original", StringComparison.Ordinal) ? "Salt" : "Pepper", Assert.Single(saved.Items).Name);
        } else {
            MealPlan saved = await db.MealPlans.AsNoTracking().Include(p => p.Days).ThenInclude(day => day.Meals)
                .SingleAsync(p => p.UserId == user.Id);
            Assert.Equal(id, saved.Id.Value);
            Assert.Equal(name, saved.Name);
            Assert.Equal(string.Equals(name, "Original", StringComparison.Ordinal) ? recipe.Id : nextRecipe.Id, Assert.Single(Assert.Single(saved.Days).Meals).RecipeId);
        }

        async Task<(Guid Id, string Name)?> CreateAsync() {
            await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
            ISender sender = reader.ServiceProvider.GetRequiredService<ISender>();
            if (shoppingList) {
                Result<ShoppingListModel> generated = await sender.Send(new GenerateShoppingListCommand(user.Id.Value, plan.Id.Value) {
                    Operation = operation,
                }, CancellationToken.None);
                if (generated.IsFailure) {
                    Assert.Equal("MealPlan.NotFound", generated.Error.Code);
                    return null;
                }
                ShoppingListItemModel item = Assert.Single(generated.Value.Items);
                bool original = string.Equals(generated.Value.Name, "Original", StringComparison.Ordinal);
                if (!original) {
                    Assert.True(withKey);
                    Assert.Equal("Revised", generated.Value.Name);
                }
                Assert.Equal(original ? "Salt" : "Pepper", item.Name);
                Assert.Equal(original ? "to taste" : "a pinch", item.Note);
                return (generated.Value.Id, generated.Value.Name);
            }

            Result<MealPlanModel> adopted = await sender.Send(new AdoptMealPlanCommand(user.Id.Value, plan.Id.Value) {
                Operation = operation,
            }, CancellationToken.None);
            if (adopted.IsFailure) {
                Assert.Equal("MealPlan.NotFound", adopted.Error.Code);
                return null;
            }
            MealPlanMealModel meal = Assert.Single(Assert.Single(adopted.Value.Days).Meals);
            bool initialVersion = string.Equals(adopted.Value.Name, "Original", StringComparison.Ordinal);
            if (!initialVersion) {
                Assert.True(withKey);
                Assert.Equal("Revised", adopted.Value.Name);
            }
            Recipe version = initialVersion ? recipe : nextRecipe;
            Assert.Equal(version.Id.Value, meal.RecipeId);
            Assert.Equal(version.Name, meal.RecipeName);
            return (adopted.Value.Id, adopted.Value.Name);
        }
    }

    [RequiresDockerFact]
    public async Task WeeklyCheckIn_MealMovesAcrossDstWeekBoundary_CountsItOnceInTheOriginalWeekAsync() {
        var race = new AfterFirstRead("Meals");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"weekly-{Guid.NewGuid():N}@example.com", "test");
        // Monday midnight in New York, immediately after the 23-hour Sunday.
        var midnight = new DateTime(2025, 3, 10, 4, 0, 0, DateTimeKind.Utc);
        var meal = Meal.Create(user.Id, midnight);
        meal.ApplyNutrition(new MealNutritionUpdate(150, 10, 5, 15, 2, 0, IsAutoCalculated: false));
        db.AddRange(user, meal);
        await db.SaveChangesAsync();

        race.Edit = async token => {
            meal.UpdateDate(midnight.AddTicks(-10));
            await db.SaveChangesAsync(token);
        };
        var query = new GetWeeklyCheckInQuery(user.Id.Value, new DateOnly(2025, 3, 10), "America/New_York");
        await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
        Result<WeeklyCheckInModel> first = await reader.ServiceProvider.GetRequiredService<ISender>().Send(query, CancellationToken.None);
        Assert.True(first.IsSuccess);
        Assert.True(race.Edited);
        Assert.Equal(IsolationLevel.RepeatableRead, race.Isolation);
        Assert.Equal(2, race.Reads);
        Assert.Equal(1, first.Value.ThisWeek.MealsLogged);
        Assert.Equal(150, first.Value.ThisWeek.TotalCalories);
        Assert.Equal(0, first.Value.LastWeek.MealsLogged);
        Assert.Equal(0, first.Value.LastWeek.TotalCalories);

        await using AsyncServiceScope nextReader = host.Services.CreateAsyncScope();
        Result<WeeklyCheckInModel> second = await nextReader.ServiceProvider.GetRequiredService<ISender>().Send(query, CancellationToken.None);
        Assert.True(second.IsSuccess);
        Assert.Equal(0, second.Value.ThisWeek.MealsLogged);
        Assert.Equal(1, second.Value.LastWeek.MealsLogged);
        Assert.Equal(150, second.Value.LastWeek.TotalCalories);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RecipeEditAndPublicationBetweenReads_ReturnOneSavedRevisionAsync(bool nested) {
        var race = new AfterFirstRead("Recipes");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"recipe-read-{Guid.NewGuid():N}@example.com", "test");
        var recipe = Recipe.Create(user.Id, "One", 1);
        RecipeStep step = recipe.AddStep(1, "Old");
        step.AddTextIngredient("Salt", "to taste");
        db.AddRange(user, recipe);
        await db.SaveChangesAsync();

        var query = new GetRecipeByIdQuery(user.Id.Value, recipe.Id.Value, IncludePublic: false);
        RecipeModel before = await ReadAsync(inSnapshot: false);
        var revisionId = Guid.NewGuid();
        race.Edit = async token => {
            recipe.UpdateIdentity(name: "Two");
            step.Update("New");
            db.Add(new RecipePublicationRevision {
                Id = revisionId,
                RecipeId = recipe.Id,
                OwnerId = user.Id.Value,
                PolicyVersionId = Guid.NewGuid(),
                CreatedAt = DateTimeOffset.UtcNow,
                ChangeJson = "null",
                ContentJson = "{}",
                Status = "Pending",
                IsCurrent = true,
            });
            await db.SaveChangesAsync(token);
        };

        RecipeModel read = await ReadAsync(nested);
        RecipeModel after = await ReadAsync(inSnapshot: false);
        Assert.True(race.Edited);
        Assert.Equal(IsolationLevel.RepeatableRead, race.Isolation);
        Assert.Equivalent(before, read, strict: true);
        Assert.Multiple(
            () => Assert.Equal("One", read.Name),
            () => Assert.Equal("Old", Assert.Single(read.Steps).Instruction),
            () => Assert.Null(read.PublicationRevisionId),
            () => Assert.Equal("Two", after.Name),
            () => Assert.Equal("New", Assert.Single(after.Steps).Instruction),
            () => Assert.Equal(revisionId, after.PublicationRevisionId),
            () => Assert.Equal("Pending", after.PublicationStatus),
            () => Assert.NotNull(read.Revision),
            () => Assert.Null(after.Revision));

        async Task<RecipeModel> ReadAsync(bool inSnapshot) {
            await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
            ISender sender = reader.ServiceProvider.GetRequiredService<ISender>();
            return ResultAssert.Success(inSnapshot
                ? await reader.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>().ExecuteAsync(
                    new ReadSnapshotBudget(TimeSpan.FromSeconds(15), MaximumQueries: 24),
                    token => sender.Send(query, token), CancellationToken.None)
                : await sender.Send(query, CancellationToken.None));
        }
    }

    [RequiresDockerFact]
    public async Task AddFavoriteDuringEdit_ProjectsTotalsAndItemCountInOneStatementAsync() {
        var race = new AfterFirstRead("Meals");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"favorite-read-{Guid.NewGuid():N}@example.com", "test");
        var other = User.Create($"favorite-other-{Guid.NewGuid():N}@example.com", "test");
        var recipe = Recipe.Create(user.Id, "First", 1);
        var second = Recipe.Create(user.Id, "Second", 1);
        var meal = Meal.Create(user.Id, new DateTime(2026, 1, 1, 10, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        meal.ApplyNutrition(new MealNutritionUpdate(150, 10, 5, 15, 2, 0, IsAutoCalculated: false));
        db.AddRange(user, other, recipe, second, meal);
        await db.SaveChangesAsync();
        race.Edit = async token => {
            db.Add(meal.AddRecipe(second.Id, RecipeServingQuantity.FromServings(1)));
            meal.ApplyNutrition(new MealNutritionUpdate(300, 20, 10, 30, 4, 0, IsAutoCalculated: false));
            await db.SaveChangesAsync(token);
        };

        await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
        FavoriteMealModel favorite = ResultAssert.Success(await reader.ServiceProvider.GetRequiredService<ISender>().Send(
            new AddFavoriteMealCommand(user.Id.Value, meal.Id.Value, "Lunch"), CancellationToken.None));
        Assert.True(race.Edited);
        Assert.Equal(1, race.Reads);
        Assert.Contains("count(", race.EditSql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("\"MealItems\"", race.EditSql, StringComparison.Ordinal);
        Assert.DoesNotContain("\"Comment\"", race.EditSql, StringComparison.Ordinal);
        // Count accepted AI items in the same statement without fetching descriptions or session notes.
        Assert.Contains("\"MealAiSessions\"", race.EditSql, StringComparison.Ordinal);
        Assert.Contains("\"Resolution\"", race.EditSql, StringComparison.Ordinal);
        Assert.DoesNotContain("\"NameEn\"", race.EditSql, StringComparison.Ordinal);
        Assert.DoesNotContain("\"Notes\"", race.EditSql, StringComparison.Ordinal);
        Assert.Multiple(
            () => Assert.Equal(150, favorite.TotalCalories),
            () => Assert.Equal(10, favorite.TotalProteins),
            () => Assert.Equal(5, favorite.TotalFats),
            () => Assert.Equal(15, favorite.TotalCarbs),
            () => Assert.Equal(1, favorite.ItemCount),
            () => Assert.Equal("Lunch", favorite.MealType));
        var saved = await db.Meals.AsNoTracking().Where(value => value.Id == meal.Id)
            .Select(value => new { value.TotalCalories, value.Items.Count }).SingleAsync();
        Assert.Equal(300, saved.TotalCalories);
        Assert.Equal(2, saved.Count);
        await using AsyncServiceScope foreign = host.Services.CreateAsyncScope();
        ResultAssert.Failure(await foreign.ServiceProvider.GetRequiredService<ISender>().Send(
            new AddFavoriteMealCommand(other.Id.Value, meal.Id.Value, "Lunch"), CancellationToken.None), "Meal.NotFound");
    }

    [RequiresDockerFact]
    public async Task FavoriteProductPageDuringDelete_KeepsCountAndPortionOnSameVersionAsync() {
        var race = new AfterFirstRead("FavoriteProducts");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"favorite-product-{Guid.NewGuid():N}@example.com", "test");
        var food = Product.Create(user.Id, "Pear", MeasurementUnit.G, 100, 120, 45, 1, 1, 8, 0, 0);
        db.AddRange(user, food);
        await db.SaveChangesAsync();
        ISender commands = writer.ServiceProvider.GetRequiredService<ISender>();
        FavoriteProductModel star = ResultAssert.Success(await commands.Send(
            new AddFavoriteProductCommand(user.Id.Value, food.Id.Value, "Snack", PreferredPortionAmount: null), CancellationToken.None));
        race.Edit = async token =>
            ResultAssert.Success(await commands.Send(new RemoveFavoriteProductCommand(user.Id.Value, star.Id), token));
        await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
        ISender sender = reader.ServiceProvider.GetRequiredService<ISender>();
        var query = new GetFavoriteProductPageQuery(user.Id.Value);
        PagedResponse<FavoriteProductModel> page = ResultAssert.Success(await sender.Send(query, CancellationToken.None));
        FavoriteProductModel row = Assert.Single(page.Data);
        Assert.Multiple(
            () => Assert.True(race.Edited),
            () => Assert.Equal(IsolationLevel.RepeatableRead, race.Isolation),
            () => Assert.Equal(1, page.TotalItems),
            () => Assert.Equal(star.Id, row.Id),
            () => Assert.False(star.HasPreferredPortion),
            () => Assert.False(row.HasPreferredPortion),
            () => Assert.Equal(120, row.PreferredPortionAmount));
        Assert.Empty(ResultAssert.Success(await sender.Send(query, CancellationToken.None)).Data);
    }

    [RequiresDockerFact]
    public async Task FavoritePageDuringEdit_KeepsOriginalVersionAndRefusesStaleRepeatAsync() {
        var race = new AfterFirstRead("FavoriteMeals");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"favorite-edit-{Guid.NewGuid():N}@example.com", "test");
        var recipe = Recipe.Create(user.Id, "First", 1);
        var meal = Meal.Create(user.Id, new DateTime(2026, 1, 1, 10, 0, 0, DateTimeKind.Utc), MealType.Lunch);
        MealItem item = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        item.ApplyRecipeSnapshot("First", imageUrl: null, 1, 98, 9.7, 4.8, 1, totalFiber: null, 0);
        meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Text, meal.Date, notes: null, [
            MealAiItemData.Create("Pear", nameLocal: null, 100, "g", 52, 0.3, 0.2, 14, 2.4, 0),
            MealAiItemData.Create("Banana", nameLocal: null, 120, "g", 105, 1, 0, 27, 3, 0, resolution: MealAiItemResolution.Rejected),
        ]);
        meal.ApplyNutrition(new MealNutritionUpdate(150, 10, 5, 15, 2.4, 0, IsAutoCalculated: true));
        db.AddRange(user, recipe, meal);
        await db.SaveChangesAsync();
        string original = meal.GetEditRevision();
        FavoriteMealModel created = ResultAssert.Success(await writer.ServiceProvider.GetRequiredService<ISender>().Send(
            new AddFavoriteMealCommand(user.Id.Value, meal.Id.Value, "Lunch"), CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal(2, created.ItemCount),
            () => Assert.Equal(2.4, created.TotalFiber),
            () => Assert.Equal(["fiberPerBase"], created.UnknownNutrients));
        ISender commands = writer.ServiceProvider.GetRequiredService<ISender>();
        FavoriteMealModel listed = Assert.Single(ResultAssert.Success(await commands.Send(
            new GetFavoriteMealsQuery(user.Id.Value), CancellationToken.None)));
        Assert.Equal(created.UnknownNutrients, listed.UnknownNutrients);
        IReadOnlyDictionary<Guid, Guid> lookup = ResultAssert.Success(await commands.Send(
            new LookupFavoriteMealsQuery(user.Id.Value, [meal.Id.Value, Guid.NewGuid()]), CancellationToken.None));
        Assert.Equal(created.Id, lookup[meal.Id.Value]);
        race.Edit = async token => {
            item.UpdateRecipeServings(RecipeServingQuantity.FromServings(2));
            meal.ApplyNutrition(new MealNutritionUpdate(300, 20, 10, 30, 4, 0, IsAutoCalculated: false));
            await db.SaveChangesAsync(token).ConfigureAwait(false);
        };
        await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
        ISender sender = reader.ServiceProvider.GetRequiredService<ISender>();
        var query = new GetFavoriteMealPageQuery(user.Id.Value, Search: "Pear");
        FavoriteMealModel row = Assert.Single(ResultAssert.Success(await sender.Send(query, CancellationToken.None)).Data);
        Assert.True(race.Edited);
        Assert.Equal(IsolationLevel.RepeatableRead, race.Isolation);
        Assert.Equal(150, row.TotalCalories);
        Assert.Equal(original, row.MealRevision);
        Assert.Equal(created.ItemCount, row.ItemCount);
        Assert.Equal(created.UnknownNutrients, row.UnknownNutrients);
        Assert.DoesNotContain("Banana", row.ItemNames, StringComparer.Ordinal);
        Assert.Empty(ResultAssert.Success(await sender.Send(query with { Search = "Banana" }, CancellationToken.None)).Data);
        FavoriteMealModel updated = Assert.Single(ResultAssert.Success(await sender.Send(query, CancellationToken.None)).Data);
        Assert.Equal(300, updated.TotalCalories);
        Assert.Null(updated.UnknownNutrients);
        Assert.Equal(meal.GetEditRevision(), updated.MealRevision);
        Assert.NotEqual(original, updated.MealRevision, StringComparer.Ordinal);
        ResultAssert.Failure(await sender.Send(new RepeatMealCommand(user.Id.Value, meal.Id.Value,
            meal.Date.AddDays(1), "Lunch", ExpectedRevision: row.MealRevision), CancellationToken.None), "Meal.Changed");
        Assert.Equal(1, await db.Meals.CountAsync(value => value.UserId == user.Id));
    }

    [RequiresDockerTheory]
    [InlineData("detail")]
    [InlineData("overview")]
    [InlineData("page-in-snapshot")]
    public async Task MealEditBetweenReads_ReturnsOneRevisionAsync(string view) {
        var race = new AfterFirstRead("Meals");
        await using WebApplicationFactory<Program> host = WithInterceptor(race);
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"meal-read-{Guid.NewGuid():N}@example.com", "test");
        var recipe = Recipe.Create(user.Id, "Example", 1);
        var meal = Meal.Create(user.Id, new DateTime(2026, 1, 1, 10, 0, 0, DateTimeKind.Utc), comment: "one");
        MealItem item = meal.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        meal.ApplyNutrition(new MealNutritionUpdate(150, 10, 5, 15, 2, 0, IsAutoCalculated: false));
        db.AddRange(user, recipe, meal);
        await db.SaveChangesAsync();
        string original = meal.GetEditRevision();
        race.Edit = async token => {
            meal.UpdateComment("two");
            item.UpdateRecipeServings(RecipeServingQuantity.FromServings(2));
            meal.ApplyNutrition(new MealNutritionUpdate(300, 20, 10, 30, 4, 0, IsAutoCalculated: false));
            await db.SaveChangesAsync(token).ConfigureAwait(false);
        };
        var query = new GetMealByIdQuery(user.Id.Value, meal.Id.Value);
        await using AsyncServiceScope reader = host.Services.CreateAsyncScope();
        ISender sender = reader.ServiceProvider.GetRequiredService<ISender>();
        MealModel read;
        if (view is "overview") {
            MealOverviewModel overview = ResultAssert.Success(await sender.Send(
                new GetMealsOverviewQuery(user.Id.Value, 1, 10, DateFrom: null, DateTo: null), CancellationToken.None));
            read = Assert.Single(overview.AllMeals.Data);
            Assert.Equal(150, Assert.Single(overview.DaySummaries).TotalCalories);
        } else if (view is "page-in-snapshot") {
            IReadSnapshotExecutor outer = reader.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>();
            var page = new GetMealsQuery(user.Id.Value, 1, 10, DateFrom: null, DateTo: null);
            read = Assert.Single(ResultAssert.Success(await outer.ExecuteAsync(
                new ReadSnapshotBudget(TimeSpan.FromSeconds(15), MaximumQueries: 32),
                token => sender.Send(page, token), CancellationToken.None)).Data);
        } else {
            read = ResultAssert.Success(await sender.Send(query, CancellationToken.None));
        }

        Assert.True(race.Edited);
        Assert.Equal(IsolationLevel.RepeatableRead, race.Isolation);
        Assert.Equal("one", read.Comment);
        Assert.Equal(150, read.TotalCalories);
        Assert.Equal(1, Assert.Single(read.Items).Amount);
        Assert.Equal(original, read.Revision);

        await using AsyncServiceScope fresh = host.Services.CreateAsyncScope();
        MealModel after = ResultAssert.Success(await fresh.ServiceProvider.GetRequiredService<ISender>().Send(query, CancellationToken.None));
        Assert.Equal("two", after.Comment);
        Assert.Equal(300, after.TotalCalories);
        Assert.Equal(2, Assert.Single(after.Items).Amount);
        Assert.NotEqual(original, after.Revision, StringComparer.Ordinal);
    }

    private WebApplicationFactory<Program> WithInterceptor(DbCommandInterceptor interceptor) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(interceptor))));

    [ExcludeFromCodeCoverage]
    private sealed class AfterFirstRead(string table) : DbCommandInterceptor {
        public Func<CancellationToken, Task>? Edit { get; set; }
        public bool Edited { get; private set; }
        public int Reads { get; private set; }
        public string EditSql { get; private set; } = string.Empty;
        public IsolationLevel? Isolation { get; private set; }

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains($"FROM \"{table}\"", StringComparison.Ordinal)) {
                Reads++;
                if (Edit is { } edit) {
                    Edit = null;
                    EditSql = command.CommandText;
                    Isolation = command.Transaction?.IsolationLevel;
                    await edit(cancellationToken);
                    Edited = true;
                }
            }
            return result;
        }
    }
}
