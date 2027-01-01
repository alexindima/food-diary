using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;
using FoodDiary.Testing;
using FoodDiary.Modules.Ai.Application.Queries.GetCompletedFoodRecognition;
using FoodDiary.Modules.Ai.Application.Queries.GetReviewedFoodRecognitionSource;
using FoodDiary.Modules.Ai.Contracts.Queries.GetCompletedFoodRecognition;
using FoodDiary.Modules.Ai.Contracts.Queries.GetReviewedFoodRecognitionSource;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class FoodRecognitionResultReaderTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ReviewedSource_ReturnsOnlyTheOwnedPhotoEvenAfterInitialNutritionFailure(bool partial) {
        FoodRecognitionJobModel complete = CompleteJob();
        FoodRecognitionJobModel job = partial ? complete with { Nutrition = null, NutritionErrorCode = "Ai.InvalidResponse" } : complete;
        IFoodRecognitionJobReader jobs = Substitute.For<IFoodRecognitionJobReader>();
        using var cancellation = new CancellationTokenSource();
        jobs.GetAsync(new UserId(job.UserId), new FoodRecognitionJobId(job.Id), cancellation.Token).Returns(job);

        Result<Guid> result = await RequestTestSender.Create(new GetReviewedFoodRecognitionSourceQueryHandler(jobs))
            .Send(new GetReviewedFoodRecognitionSourceQuery(job.UserId, job.Id), cancellation.Token);

        Assert.Equal(job.ImageAssetId, ResultAssert.Success(result));
        await jobs.Received(1).GetAsync(new UserId(job.UserId), new FoodRecognitionJobId(job.Id), cancellation.Token);
        if (partial) {
            ResultAssert.Failure(await ReadAsync(job), "Ai.RecognitionNotUsable");
        }
    }

    [Theory]
    [InlineData("missing", "Ai.RecognitionNotFound")]
    [InlineData("owner", "Ai.RecognitionNotFound")]
    [InlineData("identity", "Ai.RecognitionNotFound")]
    [InlineData("running", "Ai.RecognitionNotReady")]
    [InlineData("failed", "Ai.RecognitionNotUsable")]
    [InlineData("label", "Ai.RecognitionNotUsable")]
    [InlineData("photo", "Ai.RecognitionNotUsable")]
    [InlineData("error", "Ai.RecognitionNotUsable")]
    [InlineData("empty", "Ai.RecognitionNotUsable")]
    [InlineData("invalid", "Ai.RecognitionNotUsable")]
    public async Task ReviewedSource_RejectsUnownedOrUnusableRecognition(string scenario, string expectedCode) {
        FoodRecognitionJobModel job = CompleteJob();
        FoodRecognitionJobModel? stored = scenario switch {
            "owner" => job with { UserId = Guid.NewGuid() },
            "identity" => job with { Id = Guid.NewGuid() },
            "running" => job with { Status = "Running" },
            "failed" => job with { Status = "Failed" },
            "label" => job with { IsProductLabel = true },
            "photo" => job with { ImageAssetId = Guid.Empty },
            "error" => job with { ErrorCode = "Ai.InvalidResponse" },
            "empty" => job with { Vision = new FoodVisionModel([]) },
            "invalid" => job with { Vision = new FoodVisionModel([job.Vision!.Items[0] with { Amount = 0 }]) },
            _ => null,
        };
        IFoodRecognitionJobReader jobs = Substitute.For<IFoodRecognitionJobReader>();
        jobs.GetAsync(new UserId(job.UserId), new FoodRecognitionJobId(job.Id), CancellationToken.None).Returns(stored);

        Result<Guid> result = await RequestTestSender.Create(new GetReviewedFoodRecognitionSourceQueryHandler(jobs))
            .Send(new GetReviewedFoodRecognitionSourceQuery(job.UserId, job.Id), CancellationToken.None);

        ResultAssert.Failure(result, expectedCode);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("other-user")]
    [InlineData("other-job")]
    public async Task GetCompletedAsync_RejectsMissingOrForeignResult(string scenario) {
        FoodRecognitionJobModel job = CompleteJob();
        FoodRecognitionJobModel? stored = scenario switch {
            "other-user" => job with { UserId = Guid.NewGuid() },
            "other-job" => job with { Id = Guid.NewGuid() },
            _ => null,
        };
        IFoodRecognitionJobReader jobs = Substitute.For<IFoodRecognitionJobReader>();
        using var cancellation = new CancellationTokenSource();
        jobs.GetAsync(new UserId(job.UserId), new FoodRecognitionJobId(job.Id), cancellation.Token).Returns(stored);

        Result<CompletedFoodRecognitionModel> result = await RequestTestSender.Create(new GetCompletedFoodRecognitionQueryHandler(jobs))
            .Send(new GetCompletedFoodRecognitionQuery(job.UserId, job.Id), cancellation.Token);

        Assert.Equal(ErrorKind.NotFound, ResultAssert.Failure(result, "Ai.RecognitionNotFound").Kind);
        await jobs.Received(1).GetAsync(new UserId(job.UserId), new FoodRecognitionJobId(job.Id), cancellation.Token);
    }

    [Theory]
    [InlineData("Queued", null, "Ai.RecognitionNotReady", ErrorKind.Conflict)]
    [InlineData("Running", null, "Ai.RecognitionNotReady", ErrorKind.Conflict)]
    [InlineData("Failed", null, "Ai.RecognitionNotUsable", ErrorKind.Validation)]
    [InlineData("FutureStatus", null, "Ai.RecognitionNotUsable", ErrorKind.Validation)]
    [InlineData("succeeded", null, "Ai.RecognitionNotUsable", ErrorKind.Validation)]
    [InlineData("Succeeded", "partial-nutrition", "Ai.RecognitionNotUsable", ErrorKind.Validation)]
    public async Task GetCompletedAsync_RejectsIncompleteResults(string status, string? nutritionError, string expectedError, ErrorKind kind) {
        FoodRecognitionJobModel job = CompleteJob() with { Status = status, NutritionErrorCode = nutritionError };

        Assert.Equal(kind, ResultAssert.Failure(await ReadAsync(job), expectedError).Kind);
    }

    [Fact]
    public async Task GetCompletedAsync_ReturnsOwnedCompleteResult() {
        FoodRecognitionJobModel job = CompleteJob() with { Description = "Afternoon snack" };

        CompletedFoodRecognitionModel completed = ResultAssert.Success(await ReadAsync(job));
        CompletedFoodRecognitionItemModel item = Assert.Single(completed.Items);
        Assert.Multiple(
            () => Assert.Equal(job.Id, completed.Id),
            () => Assert.Equal(job.UserId, completed.UserId),
            () => Assert.Equal(job.ImageAssetId, completed.ImageAssetId),
            () => Assert.Equal(job.Description, completed.Description),
            () => Assert.Equal(job.UpdatedOnUtc, completed.UpdatedOnUtc),
            () => Assert.Equal(Assert.Single(job.Nutrition!.Items), item.Nutrition),
            () => Assert.Equal("Яблоко", Assert.Single(item.LocalNameCandidates)));
    }

    [Fact]
    public async Task GetCompletedAsync_MatchesLabelsAndRescalesLegacyNutritionToRecognizedPortions() {
        var apple = new FoodNutritionItemModel("Apple", 75, "g", 39, 0, 0, 10, 1, 0);
        var pear = new FoodNutritionItemModel("Pear", 25, "g", 13, 0, 0, 4, 1, 0);
        FoodRecognitionJobModel job = CompleteJob() with {
            Vision = new FoodVisionModel([
                new FoodVisionItemModel("Pear", "Груша", 40, "g", 0.9m),
                new FoodVisionItemModel(" apple ", " Яблоко ", 120, "g", 0.9m),
            ]),
            Nutrition = new FoodNutritionModel(52, 0, 0, 14, 2, 0, [apple, pear]),
        };

        CompletedFoodRecognitionModel completed = ResultAssert.Success(await ReadAsync(job));
        Assert.Collection(completed.Items,
            first => Assert.Multiple(
                () => Assert.Equal(new FoodNutritionItemModel("Pear", 40, "g", 20.8m, 0, 0, 6.4m, 1.6m, 0), first.Nutrition),
                () => Assert.Equal("Груша", Assert.Single(first.LocalNameCandidates))),
            second => Assert.Multiple(
                () => Assert.Equal(new FoodNutritionItemModel("apple", 120, "g", 62.4m, 0, 0, 16, 1.6m, 0), second.Nutrition),
                () => Assert.Equal("Яблоко", Assert.Single(second.LocalNameCandidates))));
    }

    [Fact]
    public async Task GetCompletedAsync_LinksEachRepeatedNameToItsOwnPortionAndLocalizedLabel() {
        string longLabel = new('я', 257);
        var apple = new FoodNutritionItemModel("Apple", 50, "g", 26, 0, 0, 7, 1, 0);
        FoodRecognitionJobModel job = CompleteJob() with {
            Vision = new FoodVisionModel([
                new FoodVisionItemModel("Apple", "Дольки", 20, "g", 0.9m),
                new FoodVisionItemModel("apple", longLabel, 30, "g", 0.9m),
                new FoodVisionItemModel("APPLE", " Яблоко ", 40, "g", 0.9m),
            ]),
            Nutrition = new FoodNutritionModel(78, 0, 0, 21, 3, 0, [
                apple with { Amount = 40, Calories = 20 }, apple with { Amount = 30, Calories = 15 }, apple with { Amount = 20, Calories = 10 },
            ]),
        };

        CompletedFoodRecognitionModel completed = ResultAssert.Success(await ReadAsync(job));
        Assert.Collection(completed.Items,
            first => Assert.Equal("Дольки", Assert.Single(first.LocalNameCandidates)),
            second => Assert.Empty(second.LocalNameCandidates),
            third => Assert.Equal("Яблоко", Assert.Single(third.LocalNameCandidates)));
        Assert.Equal([10m, 15m, 20m], completed.Items.Select(item => item.Nutrition.Calories));
    }

    [Theory]
    [InlineData("vision")]
    [InlineData("nutrition")]
    [InlineData("vision-error")]
    [InlineData("nutrition-error")]
    [InlineData("empty-vision")]
    [InlineData("empty-nutrition")]
    [InlineData("missing-item")]
    [InlineData("null-item")]
    [InlineData("wrong-food")]
    [InlineData("wrong-unit")]
    public async Task GetCompletedAsync_InconsistentPersistedSuccessCannotBecomeReady(string missing) {
        FoodRecognitionJobModel complete = CompleteJob();
        FoodRecognitionJobModel job = missing switch {
            "vision" => complete with { Vision = null },
            "nutrition" => complete with { Nutrition = null },
            "vision-error" => complete with { ErrorCode = "provider-error" },
            "nutrition-error" => complete with { NutritionErrorCode = "provider-error" },
            "empty-vision" => complete with { Vision = new FoodVisionModel([]) },
            "missing-item" => complete with {
                Vision = new FoodVisionModel([
                    new FoodVisionItemModel("Apple", NameLocal: null, 100, "g", 0.9m),
                    new FoodVisionItemModel("Pear", NameLocal: null, 100, "g", 0.9m),
                ]),
            },
            "null-item" => complete with { Nutrition = complete.Nutrition! with { Items = [null!] } },
            "wrong-food" => complete with { Nutrition = complete.Nutrition! with { Items = [complete.Nutrition.Items[0] with { Name = "Pear" }] } },
            "wrong-unit" => complete with { Nutrition = complete.Nutrition! with { Items = [complete.Nutrition.Items[0] with { Unit = "pcs" }] } },
            _ => complete with { Nutrition = complete.Nutrition! with { Items = [] } },
        };
        Assert.IsType<FoodRecognitionResult.Unusable>(FoodRecognitionResult.Decode(job));

        Assert.Equal(ErrorKind.Validation, ResultAssert.Failure(await ReadAsync(job), "Ai.RecognitionNotUsable").Kind);
    }

    private static Task<Result<CompletedFoodRecognitionModel>> ReadAsync(FoodRecognitionJobModel job) {
        IFoodRecognitionJobReader jobs = Substitute.For<IFoodRecognitionJobReader>();
        jobs.GetAsync(new UserId(job.UserId), new FoodRecognitionJobId(job.Id), Arg.Any<CancellationToken>()).Returns(job);
        return RequestTestSender.Create(new GetCompletedFoodRecognitionQueryHandler(jobs))
            .Send(new GetCompletedFoodRecognitionQuery(job.UserId, job.Id), CancellationToken.None);
    }

    [Fact]
    public void RepeatedFoodWithAmbiguousPortions_RequiresFreshEstimates() {
        var portion = new FoodVisionItemModel("Tea", "Чай", 250, "ml", 1);
        var estimate = new FoodNutritionItemModel("Tea", 200, "ml", 10, 0.1m, 0.1m, 1, 0, 0);
        FoodRecognitionJobModel job = CompleteJob() with {
            Vision = new FoodVisionModel([portion, portion with { Amount = 300 }]),
            Nutrition = new FoodNutritionModel(20, 0.2m, 0.2m, 2, 0, 0, [estimate, estimate]),
        };

        FoodRecognitionJobModel result = FoodRecognitionPolicy.ForRead(job);
        Assert.Same(job.Vision, result.Vision);
        Assert.Null(result.Nutrition);
        Assert.Equal("Ai.InvalidResponse", result.NutritionErrorCode);
    }

    [Fact]
    public void EquivalentUnits_AreConvertedBeforeScalingAllNutrientsAndAggregatingTotals() {
        var portion = new FoodVisionItemModel("Drink", "Напиток", 250, "ml", 1);
        var estimate = new FoodNutritionItemModel(" DRINK ", 0.5m, "л", 200, 1, 2, 30, 0.3m, 10);
        FoodRecognitionJobModel job = CompleteJob() with {
            Vision = new FoodVisionModel([portion]),
            Nutrition = new FoodNutritionModel(999, 0, 0, 0, 0, 0, [estimate]),
        };

        FoodNutritionModel nutrition = FoodRecognitionPolicy.ForRead(job).Nutrition!;
        var expected = new FoodNutritionItemModel("Drink", 250, "ml", 100, 0.5m, 1, 15, 0.15m, 5);
        Assert.Equal(expected, Assert.Single(nutrition.Items));
        Assert.Equal(new FoodNutritionModel(100, 0.5m, 1, 15, 0.15m, 5, nutrition.Items), nutrition);
    }

    [Fact]
    public void OverflowInUntrustedPortionOrTotals_DoesNotEscapeTheRecognitionBoundary() {
        Assert.Null(FoodRecognitionPolicy.NormalizePortion(decimal.MaxValue, "kg"));
        FoodRecognitionJobModel job = CompleteJob();
        FoodNutritionItemModel estimate = job.Nutrition!.Items[0] with { Calories = decimal.MaxValue };
        FoodRecognitionJobModel overflow = job with {
            Vision = new FoodVisionModel([job.Vision!.Items[0], job.Vision.Items[0]]),
            Nutrition = job.Nutrition with { Items = [estimate, estimate] },
        };
        Assert.Equal("Ai.InvalidResponse", FoodRecognitionPolicy.ForRead(overflow).NutritionErrorCode);
    }

    [Fact]
    public void ReadyResult_ExposesRequiredVisionAndNutrition() {
        FoodRecognitionJobModel job = CompleteJob();
        FoodRecognitionResult.Ready ready = Assert.IsType<FoodRecognitionResult.Ready>(FoodRecognitionResult.Decode(job));
        Assert.Multiple(
            () => Assert.Same(job, ready.Job),
            () => Assert.Same(job.Vision, ready.Vision),
            () => Assert.Same(job.Nutrition, ready.Nutrition));
    }

    private static FoodRecognitionJobModel CompleteJob() => new(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), "image", Description: null,
        "Succeeded", DateTime.UtcNow, DateTime.UtcNow,
        new FoodVisionModel([new FoodVisionItemModel("Apple", "Яблоко", 100, "g", 0.9m)]),
        new FoodNutritionModel(52, 0.3m, 0.2m, 14, 2.4m, 0, [new FoodNutritionItemModel("Apple", 100, "g", 52, 0.3m, 0.2m, 14, 2.4m, 0)]));
}
