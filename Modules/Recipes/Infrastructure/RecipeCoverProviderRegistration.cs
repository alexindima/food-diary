using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Infrastructure.Services;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Recipes.Infrastructure;

public static class RecipeCoverProviderRegistration {
    public static IServiceCollection AddRecipeCoverFileReader(this IServiceCollection services) {
        services.AddHttpClient<IRecipeCoverFileReader, RecipeCoverFileReader>(client => client.Timeout = TimeSpan.FromSeconds(8))
            .RemoveAllLoggers()
            .ConfigurePrimaryHttpMessageHandler(static () => new SocketsHttpHandler {
                AllowAutoRedirect = false,
                UseCookies = false,
                UseProxy = false,
            });
        return services;
    }
}
