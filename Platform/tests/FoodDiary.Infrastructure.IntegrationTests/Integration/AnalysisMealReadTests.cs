using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Infrastructure;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class AnalysisMealReadTests(PostgresDatabaseFixture fixture) {
    private static readonly DateTime Start = new(2026, 12, 21, 5, 0, 0, DateTimeKind.Utc);

    [RequiresDockerFact]
    public async Task ReadAsync_UsesSavedAmountsAndTotalsOnlyWithinTheOwnersHalfOpenInterval() {
        await using FoodDiaryDbContext db = await fixture.CreateDbContextAsync();
        var owner = User.Create("analysis@example.org", "hash");
        var other = User.Create("other@example.org", "hash");
        var product = Product.Create(owner.Id, "Renamed", MeasurementUnit.G, 100, 50, 380, 10, 7, 60, 8, 0);
        var mixed = Meal.Create(owner.Id, Start, MealType.Breakfast, "Private note");
        MealAiSession session = mixed.AddAiSession(imageAssetId: null, AiRecognitionSource.Text, Start, "Private", [
            new MealAiItemData("Original", nameLocal: null, 80, "g", 70, 3, 4, 5, 6, 0),
            new MealAiItemData("Pear", "Груша", 90, "g", 80, 4, 3, 2, 1, 0),
            new MealAiItemData("Rejected", nameLocal: null, 60, "g", 50, 1, 2, 3, 4, 0, resolution: MealAiItemResolution.Rejected),
        ]);
        MealItem item = mixed.AddProduct(product.Id, ProductUnitQuantity.FromUnits(125));
        item.ApplyProductSnapshot("Oats", imageUrl: null, MeasurementUnit.G, 100, 380, 10, 7, 60, 0, 0, ProductNutrient.Fiber);
        item.ApplySource(session.Items.Single(i => string.Equals(i.NameEn, "Original", StringComparison.Ordinal)).Id, MealItemOrigin.AiText);
        mixed.ApplyNutrition(new MealNutritionUpdate(555, 16, 12, 77, 1, 0, IsAutoCalculated: true));
        var manual = Meal.Create(owner.Id, Start.AddHours(2));
        manual.ApplyNutrition(new MealNutritionUpdate(111, 0, 1, 25, 0, 0, IsAutoCalculated: false));
        db.AddRange(owner, other, product, mixed, manual, Meal.Create(owner.Id, Start.AddSeconds(-1)),
            Meal.Create(owner.Id, Start.AddDays(7)), Meal.Create(other.Id, Start));
        await db.SaveChangesAsync();

        await using ServiceProvider provider = CreateServices(db);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAnalysisMealReader reader = scope.ServiceProvider.GetRequiredService<IAnalysisMealReader>();
        IReadOnlyList<AnalysisMeal>? result = await reader.ReadAsync(owner.Id, Start, Start.AddDays(7), CancellationToken.None);
        Assert.NotNull(result);
        Assert.Equal(2, result.Count);
        Assert.Equal(Start, result[0].AtUtc);
        Assert.Equal("Breakfast", result[0].Type);
        Assert.Equal(new AnalysisNutrients(555, 16, 12, 77, Fiber: null), result[0].Totals);
        Assert.Equal([new AnalysisFood("Oats", 125, "G"), new AnalysisFood("Груша", 90, "g")], result[0].Foods);
        Assert.Empty(result[1].Foods);
        Assert.Equal(new AnalysisNutrients(111, 0, 1, 25, 0), result[1].Totals);
    }

    [RequiresDockerFact]
    public async Task ReadAsync_RejectsAnOversizedPeriodInsteadOfReturningAPrefix() {
        await using FoodDiaryDbContext db = await fixture.CreateDbContextAsync();
        var user = User.Create("large@example.org", "hash");
        db.Users.Add(user);
        db.Meals.AddRange(Enumerable.Range(0, 101).Select(i => Meal.Create(user.Id, Start.AddMinutes(i))));
        await db.SaveChangesAsync();
        await using ServiceProvider provider = CreateServices(db);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAnalysisMealReader reader = scope.ServiceProvider.GetRequiredService<IAnalysisMealReader>();
        Assert.Null(await reader.ReadAsync(user.Id, Start, Start.AddDays(7), CancellationToken.None));
        Assert.Empty((await reader.ReadAsync(user.Id, Start.AddDays(2), Start.AddDays(7), CancellationToken.None))!);
    }

    private static ServiceProvider CreateServices(FoodDiaryDbContext db) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ConnectionStrings:DefaultConnection"] = db.Database.GetConnectionString(),
            }).Build());
        services.AddMealsPersistence();
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
    }
}
