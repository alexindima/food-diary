using FluentValidation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.WeeklyCheckIn.Application;

public static class DependencyInjection {
    public static IServiceCollection AddWeeklyAnalysisPreparation(this IServiceCollection services) {
        services.AddScoped<WeeklyAnalysisRegistry>();
        services.AddScoped<WeeklyAnalysisScheduler>();
        services.AddScoped<WeeklyAnalysisProcessor>();
        services.AddScoped<WeeklyAnalysisDelivery>();
        services.AddScoped<IWeeklyAnalysisPushEligibility>(provider => provider.GetRequiredService<WeeklyAnalysisDelivery>());
        services.AddScoped<AnalysisSnapshotBuilder>();
        services.AddScoped<WeeklyAnalysisPreparation>();
        services.AddScoped<IWeeklyReportSource, WeeklyReportSource>();
        return services;
    }

    public static IServiceCollection AddWeeklyCheckInModule(this IServiceCollection services) {
        services.AddFoodDiaryMediator(configuration =>
            configuration.RegisterServicesFromAssembly(typeof(DependencyInjection).Assembly));
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly, includeInternalTypes: true);
        return services;
    }
}
