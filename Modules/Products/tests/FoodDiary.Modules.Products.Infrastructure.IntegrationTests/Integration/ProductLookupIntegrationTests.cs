using System.Data.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Products.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;

namespace FoodDiary.Modules.Products.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class ProductLookupIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task ProductLookupsProjectOnlyRequestedVisibleRowsAndFollowCallerTransactionAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var viewer = User.Create("lookup-viewer@example.test", "hash");
        var other = User.Create("lookup-other@example.test", "hash");
        const ProductNutrient unknown = ProductNutrient.Fiber | ProductNutrient.Alcohol;
        const string image = "https://example.test/bun.jpg";
        var own = Product.Create(viewer.Id, "Bun", MeasurementUnit.Pcs, 1, 3, 123, 4, 5, 16, 0, 0,
            category: "Bakery", imageUrl: image, visibility: Visibility.Private, unknownNutrients: unknown);
        own.UpdateMeasurement(defaultPortionAmount: 2);
        var shared = Product.Create(other.Id, "Drink", MeasurementUnit.Ml, 100, 250, 89, 3, 4, 8, 2, 1,
            category: "Drinks", visibility: Visibility.Public);
        var hidden = Product.Create(other.Id, "Hidden", MeasurementUnit.G, 100, 30, 80, 2, 1, 12, 0, 0,
            visibility: Visibility.Private);
        var unrelated = Product.Create(other.Id, "Unrequested", MeasurementUnit.G, 100, 35, 81, 3, 2, 13, 0, 0);
        database.AddRange(viewer, other, own, shared, hidden, unrelated);
        await database.SaveChangesAsync();

        var reads = new ProjectionCapture();
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(database.Database.GetConnectionString()!)
            .AddInterceptors(reads)
            .Options;
        await using var context = new FoodDiaryDbContext(options);
        IModuleTransactionCoordinator coordinator = Substitute.For<IModuleTransactionCoordinator>();
        coordinator.CurrentTransaction.Returns(_ => context.Database.CurrentTransaction?.GetDbTransaction());
        var services = new ServiceCollection();
        services.AddSingleton<IModuleContextFactory>(context);
        services.AddSingleton(coordinator);
        services.AddProductsPersistence();
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IProductShoppingReadService shopping = scope.ServiceProvider.GetRequiredService<IProductShoppingReadService>();
        IProductMeasurementReadService measurements = scope.ServiceProvider.GetRequiredService<IProductMeasurementReadService>();
        IProductNutritionReadService nutrition = scope.ServiceProvider.GetRequiredService<IProductNutritionReadService>();
        ProductsDbContext products = scope.ServiceProvider.GetRequiredService<ProductsDbContext>();

        Assert.Empty(await shopping.GetAccessibleByIdsAsync([], viewer.Id));
        Assert.Empty(await measurements.GetAccessibleByIdsAsync([], viewer.Id));
        Assert.Empty(await nutrition.GetAccessibleByIdsAsync([], viewer.Id));
        using (var cancellation = new CancellationTokenSource()) {
            await cancellation.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => nutrition.GetAccessibleByIdsAsync([], viewer.Id, cancellation.Token));
        }
        Assert.Empty(reads.ColumnCounts);

        ProductId[] ids = [own.Id, shared.Id, own.Id, hidden.Id, ProductId.New()];
        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> items = await shopping.GetAccessibleByIdsAsync(ids, viewer.Id);
        IReadOnlyDictionary<ProductId, ProductMeasurementSnapshot> bases = await measurements.GetAccessibleByIdsAsync(ids, viewer.Id);
        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> nutrients = await nutrition.GetAccessibleByIdsAsync(ids, viewer.Id);
        Assert.Collection(reads.ColumnCounts,
            count => Assert.Equal(4, count),
            count => Assert.Equal(3, count),
            count => Assert.Equal(13, count));
        Assert.Multiple(
            () => Assert.Equal(2, items.Count),
            () => Assert.Equal(2, bases.Count),
            () => Assert.Equal(2, nutrients.Count),
            () => Assert.Equal(new ProductShoppingSnapshot(own.Id, "Bun", MeasurementUnit.Pcs, "Bakery"), items[own.Id]),
            () => Assert.Equal(new ProductShoppingSnapshot(shared.Id, "Drink", MeasurementUnit.Ml, "Drinks"), items[shared.Id]),
            () => Assert.Equal(new ProductMeasurementSnapshot(own.Id, MeasurementUnit.Pcs, 1), bases[own.Id]),
            () => Assert.Equal(new ProductMeasurementSnapshot(shared.Id, MeasurementUnit.Ml, 0), bases[shared.Id]),
            () => Assert.Equal(new ProductNutritionSnapshot(own.Id, "Bun", image, MeasurementUnit.Pcs,
                1, 123, 4, 5, 16, 0, 0, unknown, 1), nutrients[own.Id]),
            () => Assert.Equal(new ProductNutritionSnapshot(shared.Id, "Drink", ImageUrl: null, MeasurementUnit.Ml,
                100, 89, 3, 4, 8, 2, 1, ProductNutrient.None, 0), nutrients[shared.Id]),
            () => Assert.Empty(products.ChangeTracker.Entries()));

        Assert.Multiple(
            () => Assert.True(bases[shared.Id].MatchesMeasurement(0, expectedUnit: null)),
            () => Assert.False(bases[own.Id].MatchesMeasurement(0, expectedUnit: null)),
            () => Assert.True(nutrients[own.Id].MatchesMeasurement(1, "pcs")),
            () => Assert.False(nutrients[own.Id].MatchesMeasurement(1, "Ml")));

        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            Product changing = await context.Products.SingleAsync(product => product.Id == shared.Id);
            changing.ChangeVisibility(Visibility.Private);
            await context.SaveChangesAsync();

            Assert.Equal(own.Id, Assert.Single(await shopping.GetAccessibleByIdsAsync(ids, viewer.Id)).Key);
            Assert.Equal(own.Id, Assert.Single(await measurements.GetAccessibleByIdsAsync(ids, viewer.Id)).Key);
            Assert.Equal(own.Id, Assert.Single(await nutrition.GetAccessibleByIdsAsync(ids, viewer.Id)).Key);
            Assert.Same(transaction.GetDbTransaction(), products.Database.CurrentTransaction?.GetDbTransaction());
            await transaction.RollbackAsync();
        }

        Assert.Equal(items[shared.Id], Assert.Single(await shopping.GetAccessibleByIdsAsync([shared.Id], viewer.Id)).Value);
        Assert.Equal(bases[shared.Id], Assert.Single(await measurements.GetAccessibleByIdsAsync([shared.Id], viewer.Id)).Value);
        Assert.Equal(nutrients[shared.Id], Assert.Single(await nutrition.GetAccessibleByIdsAsync([shared.Id], viewer.Id)).Value);
        Assert.Null(products.Database.CurrentTransaction);
        Assert.Empty(products.ChangeTracker.Entries());
    }

    [ExcludeFromCodeCoverage]
    private sealed class ProjectionCapture : DbCommandInterceptor {
        public List<int> ColumnCounts { get; } = [];

        public override ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command,
            CommandExecutedEventData eventData,
            DbDataReader result,
            CancellationToken cancellationToken = default) {
            ColumnCounts.Add(result.FieldCount);
            return ValueTask.FromResult(result);
        }
    }
}
