using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Application.Services;
using FoodDiary.Mediator;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Images.Application;

public static class DependencyInjection {
    public static IServiceCollection AddImagesModule(this IServiceCollection services) {
        services.AddFoodDiaryMediator(configuration =>
            configuration.RegisterServicesFromAssembly(typeof(DependencyInjection).Assembly));
        services.AddScoped<IImageAssetAccessService, ImageAssetAccessService>();
        services.AddScoped<IImageAssetCleanupService, ImageAssetCleanupService>();
        services.AddScoped<IOwnedImageAssetCleanupService, ImageAssetCleanupService>();
        services.AddScoped<IRecipeImagePromotionService, RecipeImagePromotionService>();
        services.AddScoped<IPrivateImageUploadService, PrivateImageUploadService>();
        return services;
    }
}
