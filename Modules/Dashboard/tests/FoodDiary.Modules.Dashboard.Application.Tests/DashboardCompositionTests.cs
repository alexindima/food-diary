using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Application;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Statistics.Application;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetStatistics;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using FoodDiary.Results;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Dashboard.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class DashboardCompositionTests {
    [Fact]
    public async Task Statistics_WithoutAReader_FailsResolutionInsteadOfRecursing() {
        await using ServiceProvider provider = CreateServices().BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();

        InvalidOperationException exception = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            scope.ServiceProvider.GetRequiredService<ISender>().Send(CreateQuery()));

        Assert.Contains(nameof(IMealNutritionStatisticsReadService), exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Statistics_WithAnExplicitReader_InvokesItOnceThroughTheRealMediator() {
        IServiceCollection services = CreateServices();
        IMealNutritionStatisticsReadService reader = Substitute.For<IMealNutritionStatisticsReadService>();
        reader.GetStatisticsAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([]));
        services.AddScoped(_ => reader);
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        GetStatisticsQuery query = CreateQuery();
        using var cancellation = new CancellationTokenSource();

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await scope.ServiceProvider.GetRequiredService<ISender>().Send(query, cancellation.Token);

        Assert.Empty(ResultAssert.Success(result));
        await reader.Received(1).GetStatisticsAsync(
            new UserId(query.UserId!.Value), query.DateFrom, query.DateTo, query.QuantizationDays, cancellation.Token);
    }

    private static ServiceCollection CreateServices() {
        var services = new ServiceCollection();
        services.AddMealsApplication();
        services.AddStatisticsModule();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(Task.FromResult<Error?>(null));
        services.AddScoped(_ => access);
        return services;
    }

    private static GetStatisticsQuery CreateQuery() => new(
        Guid.NewGuid(), new DateTime(2026, 9, 1, 0, 0, 0, DateTimeKind.Utc),
        new DateTime(2026, 9, 2, 0, 0, 0, DateTimeKind.Utc), 1);
}
