using FoodDiary.Modules.Cycles.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Cycles.Application.Queries.GetCyclePrivacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Cycles.Application.Tests;

public partial class CyclesFeatureTests {
    [Fact]
    public async Task GetCyclePrivacy_UsesOnlyTheOwnerConsentProjection() {
        var user = User.Create("cycle-privacy@example.com", "hash");
        var privacy = new CyclePrivacyReadModel(Guid.NewGuid(), NutritionInsightsConsentGranted: false, FertilitySignalsConsentGranted: true);
        ICycleReadModelRepository repository = Substitute.For<ICycleReadModelRepository>();
        using var cancellation = new CancellationTokenSource();
        repository.GetPrivacyAsync(user.Id, cancellation.Token).Returns(privacy);
        var handler = new GetCyclePrivacyQueryHandler(repository, CreateCurrentUserAccessService(user));

        Result<CyclePrivacyReadModel?> result = await handler.Handle(new GetCyclePrivacyQuery(user.Id.Value), cancellation.Token);

        Assert.Equal(privacy, ResultAssert.Success(result));
        await repository.DidNotReceiveWithAnyArgs().GetCurrentReadModelAsync(default, default);
    }

    [Fact]
    public async Task GetCyclePrivacy_RejectsDeletedAccountBeforeReadingAnyProfile() {
        var user = User.Create("cycle-privacy-deleted@example.com", "hash");
        user.MarkDeleted(DateTime.UtcNow);
        ICycleReadModelRepository repository = Substitute.For<ICycleReadModelRepository>();
        var handler = new GetCyclePrivacyQueryHandler(repository, CreateCurrentUserAccessService(user));

        Result<CyclePrivacyReadModel?> result = await handler.Handle(new GetCyclePrivacyQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Empty(repository.ReceivedCalls());
    }
}
