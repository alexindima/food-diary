using System.Collections.ObjectModel;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Queries.GetReviewedFoodRecognitionSource;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Commands.ConfirmRecognizedMeal;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Commands.UndoRecognizedMeal;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {
    [Theory]
    [InlineData("Photo")]
    [InlineData("Text")]
    [InlineData("Voice")]
    public async Task Confirmation_ReplaysEditedPortionAndUndoesByPublicOperationKey(string source) {
        var flow = new ConfirmationFlow(source);
        bool photo = string.Equals(source, "Photo", StringComparison.Ordinal);
        MealModel saved = ResultAssert.Success(await flow.ConfirmAsync());
        MealRecognitionReceipt receipt = Assert.IsType<MealRecognitionReceipt>(flow.Receipt);
        MealAiSessionModel session = Assert.Single(saved.AiSessions);
        MealAiItemModel item = Assert.Single(session.Items);
        Assert.Multiple(
            () => Assert.Equal(flow.OperationId, receipt.RecognitionId),
            () => Assert.Equal(photo, receipt.OperationId == flow.OperationId),
            () => Assert.StartsWith("v1:", receipt.ConfirmationFingerprint, StringComparison.Ordinal),
            () => Assert.Equal(source, session.Source),
            () => Assert.Equal("Яблоко", item.NameLocal),
            () => Assert.Equal(175, item.Amount),
            () => Assert.Equal(91, saved.TotalCalories),
            () => Assert.Equal(0.85, item.Confidence),
            () => Assert.Equal("Accepted", item.Resolution),
            () => Assert.Equal(flow.Input.PostMealSatietyLevel, saved.PostMealSatietyLevel));

        MealModel replay = ResultAssert.Success(await flow.ConfirmAsync(flow.Input with { Date = flow.Input.Date.AddTicks(3) }));
        Assert.Equal(saved.Id, replay.Id);
        Assert.Equal(item.Id, Assert.Single(Assert.Single(replay.AiSessions).Items).Id);
        Assert.Equal("Undone", ResultAssert.Success(await flow.Undo.Handle(
            new UndoRecognizedMealCommand(flow.Owner.Value, flow.OperationId), CancellationToken.None)).Status);
        Assert.Equal(saved.Id, flow.Repository.DeletedMeal?.Id.Value);
        ResultAssert.Failure(await flow.ConfirmAsync(), "Meal.RecognitionDeleted");
        await flow.Outbox.Received(1).EnqueueAsync(flow.Owner, Arg.Any<CancellationToken>());
        await flow.Sender.Received(photo ? 1 : 0).Send(
            Arg.Any<GetReviewedFoodRecognitionSourceQuery>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("amount", "Meal.RecognitionConflict")]
    [InlineData("time", "Meal.RecognitionConflict")]
    [InlineData("notes", "Meal.RecognitionConflict")]
    [InlineData("edited", "Meal.RecognitionConflict")]
    [InlineData("deleted", "Meal.RecognitionDeleted")]
    [InlineData("bot", "Meal.RecognitionConflict")]
    public async Task Confirmation_RetryNeverOverwritesOrRecreatesMeal(string change, string code) {
        var flow = new ConfirmationFlow("Photo");
        ResultAssert.Success(await flow.ConfirmAsync());
        MealRecognitionReceipt receipt = Assert.IsType<MealRecognitionReceipt>(flow.Receipt);
        Assert.False(receipt.Matches(flow.Owner, flow.OperationId, flow.Input.Date));
        MealAiSessionInput session = Assert.Single(flow.Input.AiSessions);
        MealAiItemInput item = Assert.Single(session.Items);
        CreateMealCommand input = flow.Input;
        switch (change) {
            case "amount":
                input = input with { AiSessions = [session with { Items = [item with { Amount = 150 }] }] };
                break;
            case "time":
                input = input with { Date = input.Date.AddMinutes(1) };
                break;
            case "notes":
                input = input with { AiSessions = [session with { Notes = "Later" }] };
                break;
            case "edited":
                flow.Version++;
                break;
            case "deleted":
                flow.Deleted = true;
                break;
            case "bot":
                flow.Receipt = MealRecognitionReceipt.Create(flow.OperationId, flow.Owner, flow.OperationId,
                    receipt.MealId, receipt.MealVersion, input.Date, receipt.SavedAtUtc, TimeSpan.FromHours(24));
                break;
        }
        Error error = ResultAssert.Failure(await flow.ConfirmAsync(input), code);
        Assert.Equal(ErrorKind.Conflict, error.Kind);
        await flow.Outbox.Received(1).EnqueueAsync(flow.Owner, Arg.Any<CancellationToken>());
        await flow.Sender.Received(1).Send(Arg.Any<GetReviewedFoodRecognitionSourceQuery>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("pending", "Ai.RecognitionNotReady")]
    [InlineData("different-image", "Meal.InvalidRecognitionResult")]
    [InlineData("missing", "Ai.RecognitionNotFound")]
    [InlineData("invalid-item", "Meal.InvalidRecognitionResult")]
    [InlineData("empty", "Meal.InvalidRecognitionResult")]
    [InlineData("text-with-image", "Meal.InvalidRecognitionResult")]
    [InlineData("invalid-source", "Meal.InvalidRecognitionResult")]
    [InlineData("revoked", "User.Denied")]
    public async Task Confirmation_RejectsUnverifiedOrInvalidRequestsBeforeWriting(string reason, string expected) {
        var flow = new ConfirmationFlow("Photo");
        CreateMealCommand input = flow.Input;
        MealAiSessionInput session = Assert.Single(input.AiSessions);
        switch (reason) {
            case "pending":
                flow.PhotoSource = Result.Failure<Guid>(new Error("Ai.RecognitionNotReady", "Pending.", ErrorKind.Conflict));
                break;
            case "different-image":
                flow.PhotoSource = Result.Success(Guid.NewGuid());
                break;
            case "missing":
                flow.PhotoSource = Result.Failure<Guid>(new Error("Ai.RecognitionNotFound", "Not found.", ErrorKind.NotFound));
                break;
            case "invalid-item":
                input = input with { AiSessions = [session with { Items = [session.Items[0] with { Amount = -1 }] }] };
                break;
            case "empty":
                input = input with { AiSessions = [] };
                break;
            case "text-with-image":
                input = input with { AiSessions = [session with { Source = "Text" }] };
                break;
            case "invalid-source":
                input = input with { ImageAssetId = null, AiSessions = [session with { Source = "99", ImageAssetId = null }] };
                break;
            case "revoked":
                flow.Access.EnsureCanAccessAsync(flow.Owner, Arg.Any<CancellationToken>()).Returns(
                    (Error?)null, new Error("User.Denied", "Denied.", ErrorKind.Forbidden));
                break;
        }
        ResultAssert.Failure(await flow.ConfirmAsync(input), expected);
        Assert.Null(flow.Repository.LastAddedMeal);
        Assert.Null(flow.Receipt);
    }

    [ExcludeFromCodeCoverage]
    private sealed class ConfirmationFlow : IMealRecognitionTransactionRunner {
        public Guid OperationId { get; } = Guid.NewGuid();
        public UserId Owner { get; } = UserId.New();
        public ICurrentUserAccessService Access { get; } = Substitute.For<ICurrentUserAccessService>();
        public IMealAchievementEvaluationRequest Outbox { get; } = Substitute.For<IMealAchievementEvaluationRequest>();
        public ISender Sender { get; } = Substitute.For<ISender>();
        public SingleMealRepository Repository { get; }
        public CreateMealCommand Input { get; }
        public Result<Guid> PhotoSource { get; set; }
        public MealRecognitionReceipt? Receipt { get; set; }
        public uint Version { get; set; } = 17u;
        public bool Deleted { get; set; }
        public UndoRecognizedMealCommandHandler Undo { get; }
        private readonly ConfirmRecognizedMealCommandHandler _handler;

        public ConfirmationFlow(string source) {
            var clock = new StubDateTimeProvider();
            DateTime now = clock.GetUtcNow().UtcDateTime;
            Repository = new SingleMealRepository(Meal.Create(Owner, now));
            Guid? asset = string.Equals(source, "Photo", StringComparison.Ordinal) ? Guid.NewGuid() : null;
            Input = CreateMealCommand(Owner.Value, asset, [], [
                new MealAiSessionInput(asset, source, now, "Reviewed", [
                    new MealAiItemInput("Apple", "Яблоко", 175, "g", 91, 0.5, 0.3, 24, 4, 0, 0.85, "Accepted")]),
            ]);
            PhotoSource = Result.Success(asset.GetValueOrDefault());
            Sender.Send(new GetReviewedFoodRecognitionSourceQuery(Owner.Value, OperationId), Arg.Any<CancellationToken>())
                .Returns(_ => PhotoSource);
            IMealRecognitionReceiptRepository receipts = Substitute.For<IMealRecognitionReceiptRepository>();
            receipts.AddAsync(Arg.Do<MealRecognitionReceipt>(value => Receipt = value), Arg.Any<CancellationToken>())
                .Returns(Task.CompletedTask);
            receipts.FindByRecognitionAsync(Owner, OperationId, Arg.Any<CancellationToken>()).Returns(_ => Receipt);
            receipts.LockMealForUndoAsync(Owner, Arg.Any<MealId>(), Arg.Any<CancellationToken>())
                .Returns(_ => Deleted ? null : (Repository.LastAddedMeal!, Version));
            IMealNutritionService nutrition = Substitute.For<IMealNutritionService>();
            nutrition.CalculateAsync(Arg.Any<Meal>(), Owner, Arg.Any<CancellationToken>()).Returns(call =>
                Result.Success(MealNutritionCalculator.Calculate(call.Arg<Meal>(),
                    ReadOnlyDictionary<ProductId, ProductNutritionSnapshot>.Empty,
                    ReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot>.Empty)));
            var create = new CreateMealCommandHandler(Repository, nutrition, new RecordingRecentItemRepository(),
                Access, clock, AllowImageAssetAccessService.Instance, Outbox);
            _handler = new ConfirmRecognizedMealCommandHandler(this, receipts, Repository, Sender, create, Access, clock);
            Undo = new UndoRecognizedMealCommandHandler(this, receipts, Repository, Access, clock);
        }

        public Task<Result<MealModel>> ConfirmAsync(CreateMealCommand? input = null) =>
            _handler.Handle(new ConfirmRecognizedMealCommand(OperationId, input ?? Input), CancellationToken.None);

        public Task LockOperationAsync(Guid recognitionId, CancellationToken cancellationToken) {
            Assert.Equal(OperationId, recognitionId);
            return Task.CompletedTask;
        }

        public Task<T> ExecuteSerializedAsync<T>(UserId userId, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);

        public Task<uint> FlushCreatedMealAsync(MealId mealId, UserId userId, CancellationToken cancellationToken = default) {
            Assert.Equal(Repository.LastAddedMeal?.Id, mealId);
            return Task.FromResult(Version);
        }
    }
}
