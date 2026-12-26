using FoodDiary.Modules.Recipes.Infrastructure.Services;
using FoodDiary.Modules.Recipes.Infrastructure.Moderation;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence.Recipes;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Common;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Recipes.Application;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Recipes.Infrastructure;

public static class RecipesModuleRegistration {
    public static IServiceCollection AddRecipesModule(this IServiceCollection services) =>
        services.AddRecipesApplication().AddRecipesPersistence();

    public static IServiceCollection AddRecipesPersistence(this IServiceCollection services) {
        services.AddScoped(provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<RecipesDbContext>(options => new RecipesDbContext(options)));
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserDataPurgeParticipant, RecipesUserDataPurgeParticipant>());
        services.TryAddEnumerable(ServiceDescriptor.Scoped<ITelegramDiaryContentTransfer, RecipesUserDataPurgeParticipant>());
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserContentRetentionParticipant, RecipesUserContentRetentionParticipant>());
        services.AddRecipePublicationPersistence();
        services.AddScoped<IRecipeRepository>(provider => new RecipeRepository(
            provider.GetRequiredService<RecipesDbContext>(), provider.GetRequiredService<IProductSnapshotReadService>(),
            provider.GetRequiredService<IRecipeUsageQuery>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IRecipeCatalogIdReadService>(provider => new RecipeCatalogIdReadService(provider.GetRequiredService<RecipesDbContext>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IRecipeReadRepository>(static provider => provider.GetRequiredService<IRecipeRepository>());
        services.AddScoped<IRecipeWriteRepository>(static provider => provider.GetRequiredService<IRecipeRepository>());
        services.AddScoped<IRecipeNutritionWriter>(static provider => provider.GetRequiredService<IRecipeRepository>());
        services.AddScoped<IRecipeMutationTransactionRunner, EfRecipeMutationTransactionRunner>();
        services.AddScoped<IRecipeLookupService, RecipeLookupService>();
        services.AddScoped<IRecipeAccessService>(provider => new RecipeAccessService(
            provider.GetRequiredService<RecipesDbContext>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IFavoriteRecipeSourceReadService, FavoriteRecipeSourceReadService>();
        return services;
    }

    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        RecipesDbContext owned = provider.GetRequiredService<RecipesDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
