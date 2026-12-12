using System.Data;
using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Results;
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

        race.Edit = async token => {
            var replacement = new SaveCatalogMealPlanCommand(plan.Id.Value, "Revised", Description: null, "Balanced", 1, 2000, IsPublished: true,
                [new CatalogDayInput(1, [new CatalogMealInput("Breakfast", nextRecipe.Id.Value, 1)])]);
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

    private WebApplicationFactory<Program> WithInterceptor(DbCommandInterceptor interceptor) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(interceptor))));

    [ExcludeFromCodeCoverage]
    private sealed class AfterFirstRead(string table) : DbCommandInterceptor {
        public Func<CancellationToken, Task>? Edit { get; set; }
        public bool Edited { get; private set; }
        public int Reads { get; private set; }
        public IsolationLevel? Isolation { get; private set; }

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains($"FROM \"{table}\"", StringComparison.Ordinal)) {
                Reads++;
                if (Edit is { } edit) {
                    Edit = null;
                    Isolation = command.Transaction?.IsolationLevel;
                    await edit(cancellationToken);
                    Edited = true;
                }
            }
            return result;
        }
    }
}
