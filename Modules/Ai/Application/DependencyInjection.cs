using FluentValidation;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Mediator;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Ai.Application;

public static class DependencyInjection {
    public static IServiceCollection AddAiApplication(this IServiceCollection services) {
        services.AddFoodDiaryMediator(configuration =>
            configuration.RegisterServicesFromAssembly(typeof(DependencyInjection).Assembly));
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly, includeInternalTypes: true);
        services.AddScoped<IOpenAiFoodService, OpenAiFoodService>();
        services.AddScoped<WeeklyPromptResolver>();
        services.AddScoped<IWeeklyReportVersions>(provider => provider.GetRequiredService<WeeklyPromptResolver>());
        services.AddScoped<IWeeklyReportGenerator, WeeklyAnalysisService>();
        return services;
    }
}
