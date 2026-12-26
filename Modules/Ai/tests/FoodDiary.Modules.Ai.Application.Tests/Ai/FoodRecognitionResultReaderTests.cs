using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;
using FoodDiary.Testing;
using FoodDiary.Modules.Ai.Application.Queries.GetCompletedFoodRecognition;
using FoodDiary.Modules.Ai.Contracts.Queries.GetCompletedFoodRecognition;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Tests.Ai;

[ExcludeFromCodeCoverage]
public sealed class FoodRecognitionResultReaderTests {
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
    public async Task GetCompletedAsync_MatchesLabelsByNameAndPreservesNutritionRows() {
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
                () => Assert.Equal(apple, first.Nutrition),
                () => Assert.Equal("Яблоко", Assert.Single(first.LocalNameCandidates))),
            second => Assert.Multiple(
                () => Assert.Equal(pear, second.Nutrition),
                () => Assert.Equal("Груша", Assert.Single(second.LocalNameCandidates))));
    }

    [Fact]
    public async Task GetCompletedAsync_PreservesOrderedCandidatesForDuplicateNames() {
        string longLabel = new('я', 257);
        var apple = new FoodNutritionItemModel("Apple", 50, "g", 26, 0, 0, 7, 1, 0);
        FoodRecognitionJobModel job = CompleteJob() with {
            Vision = new FoodVisionModel([
                new FoodVisionItemModel("Apple", " ", 20, "g", 0.9m),
                new FoodVisionItemModel("apple", longLabel, 30, "g", 0.9m),
                new FoodVisionItemModel("APPLE", " Яблоко ", 40, "g", 0.9m),
            ]),
            Nutrition = new FoodNutritionModel(78, 0, 0, 21, 3, 0, [apple, apple, apple with { Name = "Pear" }]),
        };

        CompletedFoodRecognitionModel completed = ResultAssert.Success(await ReadAsync(job));
        Assert.Collection(completed.Items,
            first => Assert.Equal([longLabel, "Яблоко"], first.LocalNameCandidates, StringComparer.Ordinal),
            second => Assert.Equal([longLabel, "Яблоко"], second.LocalNameCandidates, StringComparer.Ordinal),
            third => Assert.Empty(third.LocalNameCandidates));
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
