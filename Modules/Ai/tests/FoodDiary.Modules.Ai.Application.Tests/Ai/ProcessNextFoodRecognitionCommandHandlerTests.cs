using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Commands.AnalyzeFoodImage;
using FoodDiary.Modules.Ai.Application.Commands.CalculateFoodNutrition;
using FoodDiary.Modules.Ai.Application.Commands.ProcessNextFoodRecognition;
using FoodDiary.Modules.Ai.Contracts.Commands.ProcessNextFoodRecognition;
using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class ProcessNextFoodRecognitionCommandHandlerTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task EmptyPoll_AlwaysChecksForWorkAndRunsOnlyScheduledMaintenance(bool scheduled) {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        var handler = new ProcessNextFoodRecognitionCommandHandler(store, Substitute.For<ISender>());

        Assert.False(await handler.Handle(new ProcessNextFoodRecognitionCommand(scheduled), CancellationToken.None));

        await store.Received(scheduled ? 1 : 0).MaintainAsync(CancellationToken.None);
        await store.Received(1).ClaimAsync(CancellationToken.None);
    }

    [Fact]
    public async Task ProductLabel_PersistsDirectResultAndSkipsEstimatedNutrition() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        var extra = new FoodRecognitionImageModel(Guid.NewGuid(), "https://example.com/label");
        FoodRecognitionJobModel job = Job() with { IsProductLabel = true, AdditionalImages = [extra] };
        var label = new ProductLabelModel("Yogurt", Brand: null, 100, "g", 63, 5, 2, 6, Fiber: null, Alcohol: null, Notes: null);
        var vision = new FoodVisionModel([], ProductLabel: label);
        var claim = new FoodRecognitionClaim(job);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim);
        store.SaveVisionAsync(claim, vision, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(vision));
        Assert.True(await new ProcessNextFoodRecognitionCommandHandler(store, sender).Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));
        await sender.Received(1).Send(Arg.Is<AnalyzeFoodImageCommand>(command => command.IsProductLabel && command.AdditionalImageAssetIds!.Single() == extra.ImageAssetId), Arg.Any<CancellationToken>());
        await sender.DidNotReceive().Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>());
        await store.Received(1).CompleteAsync(claim, FoodRecognitionCompletion.WithoutNutrition, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProcessNextAsync_EmptyVisionCompletesWithoutChargingForNutrition() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        FoodRecognitionJobModel job = Job();
        var vision = new FoodVisionModel([]);
        var claim = new FoodRecognitionClaim(job);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim);
        store.SaveVisionAsync(claim, vision, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(vision));

        Assert.True(await new ProcessNextFoodRecognitionCommandHandler(store, sender).Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));

        await store.Received(1).CompleteAsync(claim, FoodRecognitionCompletion.WithoutNutrition, Arg.Any<CancellationToken>());
        await sender.DidNotReceive().Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProcessNextAsync_SavesVisionBeforeNutritionAndUsesDistinctStableQuotaIds() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        FoodRecognitionJobModel job = Job();
        var vision = new FoodVisionModel([new FoodVisionItemModel("Apple", NameLocal: null, 100, "g", 1)]);
        var nutrition = new FoodNutritionModel(52, 0, 0, 14, 2, 0, [new FoodNutritionItemModel("Apple", 100, "g", 52, 0, 0, 14, 2, 0)]);
        var claim = new FoodRecognitionClaim(job);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim);
        store.SaveVisionAsync(claim, vision, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(vision));
        sender.Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(nutrition));
        var processor = new ProcessNextFoodRecognitionCommandHandler(store, sender);

        Assert.True(await processor.Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));

        Received.InOrder(() => {
            _ = store.ClaimAsync(Arg.Any<CancellationToken>());
            _ = sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>());
            _ = store.SaveVisionAsync(claim, vision, Arg.Any<CancellationToken>());
            _ = sender.Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>());
            _ = store.CompleteAsync(claim, FoodRecognitionCompletion.WithNutrition(nutrition), Arg.Any<CancellationToken>());
        });
        var first = (AnalyzeFoodImageCommand)sender.ReceivedCalls().First().GetArguments()[0]!;
        var second = (CalculateFoodNutritionCommand)sender.ReceivedCalls().Last().GetArguments()[0]!;
        Assert.Matches("^[0-9A-F]{64}$", first.RequestId);
        Assert.NotEqual(first.RequestId, second.RequestId, StringComparer.Ordinal);
    }

    [Fact]
    public async Task ProcessNextAsync_MismatchedNutritionIsPartialAndRetainsNormalizedImagePositions() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        var claim = new FoodRecognitionClaim(Job());
        var vision = new FoodVisionModel([new FoodVisionItemModel("Apple", "Яблоко", 0.1m, "кг", 1, 0.2m, 0.75m, 0.9m)]);
        var other = new FoodNutritionItemModel("Pear", 100, "g", 50, 0, 0, 10, 1, 0);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim);
        store.SaveVisionAsync(claim, Arg.Any<FoodVisionModel>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(vision));
        sender.Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new FoodNutritionModel(50, 0, 0, 10, 1, 0, [other])));

        await new ProcessNextFoodRecognitionCommandHandler(store, sender).Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None);

        FoodVisionItemModel expected = vision.Items[0] with { Amount = 100, Unit = "g" };
        await store.Received(1).SaveVisionAsync(claim, Arg.Is<FoodVisionModel>(v => v.Items.Single() == expected), CancellationToken.None);
        await store.Received(1).CompleteAsync(claim, FoodRecognitionCompletion.NutritionFailed("Ai.InvalidResponse"), CancellationToken.None);
        await sender.Received(1).Send(Arg.Is<CalculateFoodNutritionCommand>(c => c.Items.Single() == expected), CancellationToken.None);
    }

    [Fact]
    public async Task ProcessNextAsync_ProviderFailureIsTerminalWithoutNutritionOrAutomaticRetry() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        FoodRecognitionJobModel job = Job();
        var claim = new FoodRecognitionClaim(job);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim, (FoodRecognitionClaim?)null);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>())
            .Returns(Result.Failure<FoodVisionModel>(AiErrors.OpenAiFailed("timeout")));
        var processor = new ProcessNextFoodRecognitionCommandHandler(store, sender);

        Assert.True(await processor.Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));
        Assert.False(await processor.Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));

        await store.Received(1).CompleteAsync(claim, FoodRecognitionCompletion.VisionFailed("Ai.OpenAiFailed"), Arg.Any<CancellationToken>());
        await sender.Received(1).Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>());
        await sender.DidNotReceive().Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProcessNextAsync_LostClaimNeverStartsSecondPaidStage() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        FoodRecognitionJobModel job = Job();
        var claim = new FoodRecognitionClaim(job);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new FoodVisionModel([])));
        store.SaveVisionAsync(claim, Arg.Any<FoodVisionModel>(), Arg.Any<CancellationToken>()).Returns(returnThis: false);

        await new ProcessNextFoodRecognitionCommandHandler(store, sender).Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None);

        await sender.DidNotReceive().Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>());
        await store.DidNotReceive().CompleteAsync(Arg.Any<FoodRecognitionClaim>(), Arg.Any<FoodRecognitionCompletion>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProcessNextAsync_NutritionFailurePreservesVisionAndDoesNotRepeatIt() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        FoodRecognitionJobModel job = Job();
        var vision = new FoodVisionModel([new FoodVisionItemModel("Apple", NameLocal: null, 100, "g", 1)]);
        var claim = new FoodRecognitionClaim(job);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(claim);
        store.SaveVisionAsync(claim, vision, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(vision));
        sender.Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>())
            .Returns(Result.Failure<FoodNutritionModel>(AiErrors.QuotaExceeded()));

        await new ProcessNextFoodRecognitionCommandHandler(store, sender).Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None);

        await store.Received(1).CompleteAsync(claim, FoodRecognitionCompletion.NutritionFailed("Ai.QuotaExceeded"), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ReusedPublicId_UsesNewQuotaKeysForBothStages() {
        IFoodRecognitionJobStore store = Substitute.For<IFoodRecognitionJobStore>();
        ISender sender = Substitute.For<ISender>();
        FoodRecognitionJobModel job = Job();
        var first = new FoodRecognitionClaim(job);
        var second = new FoodRecognitionClaim(job);
        var vision = new FoodVisionModel([new FoodVisionItemModel("Apple", NameLocal: null, 100, "g", 1)]);
        store.ClaimAsync(Arg.Any<CancellationToken>()).Returns(first, second);
        store.SaveVisionAsync(Arg.Any<FoodRecognitionClaim>(), vision, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        sender.Send(Arg.Any<AnalyzeFoodImageCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Success(vision));
        sender.Send(Arg.Any<CalculateFoodNutritionCommand>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new FoodNutritionModel(52, 0, 0, 14, 2, 0, [])));
        var processor = new ProcessNextFoodRecognitionCommandHandler(store, sender);

        Assert.True(await processor.Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));
        Assert.True(await processor.Handle(new ProcessNextFoodRecognitionCommand(), CancellationToken.None));

        string[] keys = [.. sender.ReceivedCalls().Select(call => call.GetArguments()[0] switch {
            AnalyzeFoodImageCommand image => image.RequestId,
            CalculateFoodNutritionCommand nutrition => nutrition.RequestId,
            _ => throw new InvalidOperationException("Unexpected provider operation."),
        })];
        Assert.Equal(4, keys.Distinct(StringComparer.Ordinal).Count());
    }

    private static FoodRecognitionJobModel Job() => new(
        Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "https://example.com/image", Description: null, "Running", DateTime.UtcNow, DateTime.UtcNow);
}
