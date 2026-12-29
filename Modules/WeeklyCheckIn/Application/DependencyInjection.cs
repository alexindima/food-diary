using FluentValidation;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Commands.PrepareWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Commands.RenewWeeklyReportLease;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.FeatureRollouts.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.PrepareWeeklyReport;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.RenewWeeklyReportLease;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.WeeklyCheckIn.Application;

public static class DependencyInjection {
    public static IServiceCollection AddWeeklyAnalysisPreparation(this IServiceCollection services) {
        services.AddScoped<IWeeklyAnalysisOfferPolicy, WeeklyAnalysisOfferPolicy>();
        services.AddScoped<WeeklyAnalysisRegistry>();
        services.AddScoped<WeeklyAnalysisScheduler>();
        services.AddScoped<WeeklyAnalysisProcessor>();
        services.AddScoped<WeeklyAnalysisDelivery>();
        services.AddScoped<IWeeklyAnalysisPushEligibility>(provider => provider.GetRequiredService<WeeklyAnalysisDelivery>());
        services.AddScoped<AnalysisSnapshotBuilder>();
        services.AddScoped<WeeklyAnalysisPreparation>();
        // JobManager loads only the analysis subset. The API also scans the full module.
        services.TryAddTransient<IRequestHandler<PrepareWeeklyReportCommand, WeeklyReportJob?>, PrepareWeeklyReportCommandHandler>();
        services.TryAddTransient<IRequestHandler<RenewWeeklyReportLeaseCommand, bool>, RenewWeeklyReportLeaseCommandHandler>();
        return services;
    }

    public static IServiceCollection AddWeeklyCheckInModule(this IServiceCollection services) {
        services.AddSingleton(new FeatureDefinition(
            AssistantFeature.Key, "AI nutrition assistant", "ИИ-помощник по питанию",
            "Chat about meals and get personalized suggestions. Requires Premium or an active trial and consent.",
            "Чат о питании с персональными рекомендациями. Нужны Premium или активный пробный период и согласие пользователя."));
        services.TryAddSingleton<AssistantOptions>();
        services.AddScoped<AssistantReader>();
        services.AddScoped<AssistantService>();
        services.AddScoped<AssistantContextBuilder>();
        services.AddFoodDiaryMediator(configuration =>
            configuration.RegisterServicesFromAssembly(typeof(DependencyInjection).Assembly));
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly, includeInternalTypes: true);
        return services;
    }
}
