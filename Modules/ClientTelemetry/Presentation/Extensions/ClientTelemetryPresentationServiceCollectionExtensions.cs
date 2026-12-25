using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs;
using FoodDiary.Presentation.Api.Extensions;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.ClientTelemetry.Presentation.Extensions;

public static class ClientTelemetryPresentationServiceCollectionExtensions {
    public static IServiceCollection AddClientTelemetryPresentation(this IServiceCollection services) {
        services.AddScoped<ClientTelemetryHttpProcessor>();
        return services.AddPresentationAssembly(typeof(ClientTelemetryPresentationServiceCollectionExtensions).Assembly);
    }
}
