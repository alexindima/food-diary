using FoodDiary.Presentation.Api.Extensions;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Fasting.Presentation.Extensions;

public static class FastingPresentationServiceCollectionExtensions {
    public static IServiceCollection AddFastingPresentation(this IServiceCollection services) {
        return services.AddPresentationAssembly(typeof(FastingPresentationServiceCollectionExtensions).Assembly);
    }
}
