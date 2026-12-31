using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Meals.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Contracts.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Application;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Meals.Infrastructure;

public static class MealsModuleRegistration {
    public static IServiceCollection AddMealsModule(this IServiceCollection services) {
        services.AddSingleton<IMealDayUndoProtector, MealDayUndoProtector>();
        services.AddScoped<IMealDayRepeatStore>(static provider => new MealDayRepeatStore(
            provider.GetRequiredService<MealsDbContext>(), provider.GetRequiredService<IModuleTransactionCoordinator>(),
            CreateTransactionSynchronizer(provider)));
        return services.AddMealsApplication().AddMealsPersistence();
    }

    public static IServiceCollection AddMealsPersistence(this IServiceCollection services) {
        services.AddScoped(provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<MealsDbContext>(options => new MealsDbContext(options)));
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserDataPurgeParticipant, MealsUserDataPurgeParticipant>());
        services.TryAddEnumerable(ServiceDescriptor.Scoped<ITelegramDiaryContentTransfer, MealsDiaryContentTransfer>());
        services.AddScoped<IMealDailyCalorieReadService, MealDailyCalorieReadService>();
        services.AddScoped<IAnalysisMealReader>(static provider => new AnalysisMealReader(
            provider.GetRequiredService<MealsDbContext>().Meals, CreateTransactionSynchronizer(provider),
            provider.GetRequiredService<IReadSnapshotExecutor>()));
        services.AddScoped<IMealNutritionByDayReader>(static provider => new MealNutritionByDayReader(
            provider.GetRequiredService<MealsDbContext>().Meals, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IMealNutritionStatisticsReadService>(static provider => new MealNutritionStatisticsReadService(
            provider.GetRequiredService<MealsDbContext>().Meals, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IMealRepository>(static provider => new MealRepository(
            provider.GetRequiredService<MealsDbContext>().Meals,
            provider.GetRequiredService<IProductSnapshotReadService>(),
            provider.GetRequiredService<IMealSourceSnapshotQuery>(), CreateTransactionSynchronizer(provider),
            provider.GetService<TimeProvider>()));
        services.AddScoped<IMealRecognitionTransactionRunner, EfMealRecognitionTransactionRunner>();
        services.AddScoped(static provider => new MealRecognitionReceiptRepository(
            provider.GetRequiredService<MealsDbContext>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IMealRecognitionReceiptRepository>(static provider => provider.GetRequiredService<MealRecognitionReceiptRepository>());
        services.AddScoped<IMealRecognitionOperationReader>(static provider => provider.GetRequiredService<MealRecognitionReceiptRepository>());
        services.AddScoped<IMealReadRepository>(static provider => provider.GetRequiredService<IMealRepository>());
        services.AddScoped<IMealProjectionReadRepository>(static provider => provider.GetRequiredService<IMealRepository>());
        services.AddScoped<IMealActivityReadRepository>(static provider => provider.GetRequiredService<IMealRepository>());
        services.AddScoped<IMealWriteRepository>(static provider => provider.GetRequiredService<IMealRepository>());

        return services;
    }
    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        MealsDbContext owned = provider.GetRequiredService<MealsDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
