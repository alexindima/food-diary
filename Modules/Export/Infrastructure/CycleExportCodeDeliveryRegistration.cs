using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Infrastructure.Services;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Export.Infrastructure;

internal static class CycleExportCodeDeliveryRegistration {
    internal static IServiceCollection AddCycleExportCodeDelivery(this IServiceCollection services) {
        services.AddHttpClient<ICycleExportCodeDelivery, CycleExportCodeDelivery>(client => {
            client.Timeout = TimeSpan.FromSeconds(8);
            client.MaxResponseContentBufferSize = 64 * 1024;
        }).ConfigurePrimaryHttpMessageHandler(static () => new SocketsHttpHandler {
            AllowAutoRedirect = false,
            UseCookies = false,
            UseProxy = false,
        }).RemoveAllLoggers();
        return services;
    }
}
