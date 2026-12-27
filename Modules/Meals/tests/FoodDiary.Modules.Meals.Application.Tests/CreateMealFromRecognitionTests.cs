using FoodDiary.Modules.Meals.Application.Mappings;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Queries.GetCompletedFoodRecognition;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Commands.CreateMealFromRecognition;
using FoodDiary.Modules.Meals.Application.Common;

using FoodDiary.Modules.Meals.Application.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class CreateMealFromRecognitionTests {
    [Theory]
    [InlineData("access")]
    [InlineData("locked-access")]
    [InlineData("id")]
    [InlineData("time")]
    [InlineData("foreign-result")]
    [InlineData("wrong-id")]
    [InlineData("missing-image")]
    [InlineData("empty-items")]
    [InlineData("create-failure")]
    public async Task FailedValidationOrCreation_DoesNotPersistReceipt(string scenario) {
        bool Is(string value) => string.Equals(scenario, value, StringComparison.Ordinal);
        var owner = UserId.New();
        DateTime now = DateTime.UtcNow;
        CompletedFoodRecognitionModel job = CreateRecognition(owner, now);
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        if (Is("access")) {
            access.EnsureCanAccessAsync(owner, Arg.Any<CancellationToken>()).Returns(new Error("User.Denied", "Denied"));
        } else if (Is("locked-access")) {
            access.EnsureCanAccessAsync(owner, Arg.Any<CancellationToken>()).Returns((Error?)null, new Error("User.Denied", "Denied"));
        }
        ISender reader = Substitute.For<ISender>();
        CompletedFoodRecognitionModel returned = scenario switch {
            "foreign-result" => job with { UserId = Guid.NewGuid() },
            "wrong-id" => job with { Id = Guid.NewGuid() },
            "missing-image" => job with { ImageAssetId = Guid.Empty },
            "empty-items" => job with { Items = [] },
            _ => job,
        };
        reader.Send(new GetCompletedFoodRecognitionQuery(owner.Value, job.Id), Arg.Any<CancellationToken>()).Returns(Result.Success(returned));
        IRequestHandler<CreateMealCommand, Result<MealModel>> create = Substitute.For<IRequestHandler<CreateMealCommand, Result<MealModel>>>();
        create.Handle(Arg.Any<CreateMealCommand>(), Arg.Any<CancellationToken>()).Returns(Result.Failure<MealModel>(new Error("Meal.CreateFailed", "Failed")));
        IMealRecognitionReceiptRepository receipts = Substitute.For<IMealRecognitionReceiptRepository>();

        Result<RecognizedMealCreationModel> result = await new CreateMealFromRecognitionCommandHandler(new InlineTransactions(), receipts, reader, create, access, TimeProvider.System)
            .Handle(new CreateMealFromRecognitionCommand(owner.Value, Is("id") ? Guid.Empty : job.Id, Is("time") ? DateTime.SpecifyKind(now, DateTimeKind.Unspecified) : now), CancellationToken.None);

        string expected = scenario switch {
            "access" or "locked-access" => "User.Denied",
            "id" or "time" => "Meal.InvalidRecognitionOperation",
            "foreign-result" or "wrong-id" or "missing-image" or "empty-items" => "Meal.InvalidRecognitionResult",
            _ => "Meal.CreateFailed",
        };
        Assert.Equal(expected, result.Error.Code);
        await receipts.DidNotReceive().AddAsync(Arg.Any<MealRecognitionReceipt>(), Arg.Any<CancellationToken>());
        await create.Received(Is("create-failure") ? 1 : 0).Handle(Arg.Any<CreateMealCommand>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("matching")]
    [InlineData("no-candidate")]
    [InlineData("overlong")]
    [InlineData("maximum-length")]
    [InlineData("duplicates")]
    public async Task CompletedRecognition_UsesExistingCreateHandlerAndPersistsReceipt(string scenario) {
        var owner = new UserId(Guid.NewGuid());
        DateTime now = new(2026, 9, 12, 12, 0, 0, DateTimeKind.Utc);
        string maximum = new('я', 256);
        string overlong = new('я', 257);
        string[] candidates = scenario switch {
            "no-candidate" => [],
            "overlong" => [overlong],
            "maximum-length" => [maximum],
            "duplicates" => [overlong, "Яблоко", "Другой вариант"],
            _ => ["Яблоко"],
        };
        string? expectedLocalName = scenario switch {
            "no-candidate" or "overlong" => null,
            "maximum-length" => maximum,
            _ => "Яблоко",
        };
        CompletedFoodRecognitionModel job = CreateRecognition(owner, now.AddMinutes(-5), candidates);
        var meal = Meal.Create(owner, now);
        IMealRecognitionReceiptRepository receipts = Substitute.For<IMealRecognitionReceiptRepository>();
        ISender reader = Substitute.For<ISender>();
        reader.Send(new GetCompletedFoodRecognitionQuery(UserId: owner.Value, JobId: job.Id), Arg.Any<CancellationToken>()).Returns(Result.Success(job));
        IRequestHandler<CreateMealCommand, Result<MealModel>> create = Substitute.For<IRequestHandler<CreateMealCommand, Result<MealModel>>>();
        CreateMealCommand? input = null;
        create.Handle(Arg.Do<CreateMealCommand>(command => input = command), Arg.Any<CancellationToken>()).Returns(Result.Success(MealsFeatureTests.ToMealProjectionReadModel(meal).ToModel()));
        var handler = new CreateMealFromRecognitionCommandHandler(new InlineTransactions(), receipts, reader, create,
            Substitute.For<ICurrentUserAccessService>(), TimeProvider.System);

        Result<RecognizedMealCreationModel> result = await handler.Handle(new CreateMealFromRecognitionCommand(owner.Value, job.Id, now), CancellationToken.None);

        RecognizedMealCreationModel saved = ResultAssert.Success(result);
        Assert.NotNull(input);
        MealAiSessionInput session = Assert.Single(input.AiSessions);
        MealAiItemInput item = Assert.Single(session.Items);
        Assert.Multiple(
            () => Assert.Equal(meal.Id.Value, saved.MealId),
            () => Assert.Equal(job.Id, saved.OperationId),
            () => Assert.Equal(owner.Value, input.UserId),
            () => Assert.Equal(now, input.Date),
            () => Assert.Equal(job.Description, input.Comment),
            () => Assert.Equal(job.ImageAssetId, input.ImageAssetId),
            () => Assert.True(input.IsNutritionAutoCalculated),
            () => Assert.Equal(job.ImageAssetId, session.ImageAssetId),
            () => Assert.Equal(job.UpdatedOnUtc, session.RecognizedAtUtc),
            () => Assert.Equal("Photo", session.Source),
            () => Assert.Equal(new MealAiItemInput("Apple", expectedLocalName, 100, "g", 52, 0.3, 0.2, 14, 2.4, 0), item));
        await create.Received(1).Handle(Arg.Any<CreateMealCommand>(), Arg.Any<CancellationToken>());
        await receipts.Received(1).AddAsync(Arg.Is<MealRecognitionReceipt>(receipt => receipt.MealId == meal.Id &&
            receipt.MealVersion == 7 && receipt.RecognitionId == job.Id), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task Replay_DoesNotNeedRetainedAiJobOrRecreateDeletedMeal(bool undone, bool deleted) {
        var owner = new UserId(Guid.NewGuid());
        DateTime now = new(2026, 9, 12, 12, 0, 0, DateTimeKind.Utc);
        var id = Guid.NewGuid();
        var receipt = MealRecognitionReceipt.Create(id, owner, id, new MealId(Guid.NewGuid()), 7, now, now, TimeSpan.FromHours(24));
        if (undone) {
            receipt.TryUndo(currentMealVersion: null, now);
        }
        IMealRecognitionReceiptRepository receipts = Substitute.For<IMealRecognitionReceiptRepository>();
        receipts.FindByRecognitionAsync(owner, id, Arg.Any<CancellationToken>()).Returns(receipt);
        if (!deleted) {
            receipts.LockMealForUndoAsync(owner, receipt.MealId, Arg.Any<CancellationToken>()).Returns((Meal.Create(owner, now), 8u));
        }
        ISender reader = Substitute.For<ISender>();
        IRequestHandler<CreateMealCommand, Result<MealModel>> create = Substitute.For<IRequestHandler<CreateMealCommand, Result<MealModel>>>();
        var handler = new CreateMealFromRecognitionCommandHandler(new InlineTransactions(), receipts, reader, create,
            Substitute.For<ICurrentUserAccessService>(), TimeProvider.System);

        Result<RecognizedMealCreationModel> result = await handler.Handle(new CreateMealFromRecognitionCommand(owner.Value, id, now.AddTicks(3)), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(receipt.MealId.Value, result.Value.MealId);
        Assert.Equal(undone || deleted, result.Value.Undone);
        Assert.Equal(undone || deleted, receipt.UndoneAtUtc.HasValue);
        await reader.DidNotReceive().Send(Arg.Any<GetCompletedFoodRecognitionQuery>(), Arg.Any<CancellationToken>());
        await create.DidNotReceive().Handle(Arg.Any<CreateMealCommand>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ReusingRecognitionWithDifferentTime_ReturnsConflict() {
        var owner = new UserId(Guid.NewGuid());
        DateTime now = new(2026, 9, 12, 12, 0, 0, DateTimeKind.Utc);
        var id = Guid.NewGuid();
        var receipt = MealRecognitionReceipt.Create(id, owner, id, new MealId(Guid.NewGuid()), 7, now, now, TimeSpan.FromHours(24));
        IMealRecognitionReceiptRepository receipts = Substitute.For<IMealRecognitionReceiptRepository>();
        receipts.FindByRecognitionAsync(owner, id, Arg.Any<CancellationToken>()).Returns(receipt);
        ISender reader = Substitute.For<ISender>();
        var handler = new CreateMealFromRecognitionCommandHandler(new InlineTransactions(), receipts, reader,
            Substitute.For<IRequestHandler<CreateMealCommand, Result<MealModel>>>(), Substitute.For<ICurrentUserAccessService>(), TimeProvider.System);

        Result<RecognizedMealCreationModel> result = await handler.Handle(new CreateMealFromRecognitionCommand(owner.Value, id, now.AddMinutes(1)), CancellationToken.None);

        Assert.Equal("Meal.RecognitionConflict", result.Error.Code);
        await reader.DidNotReceive().Send(Arg.Any<GetCompletedFoodRecognitionQuery>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task InvalidOrUnavailableRecognition_DoesNotCreateMeal(bool unavailable) {
        var owner = new UserId(Guid.NewGuid());
        DateTime now = DateTime.UtcNow;
        CompletedFoodRecognitionModel job = CreateRecognition(owner, now);
        ISender reader = Substitute.For<ISender>();
        reader.Send(new GetCompletedFoodRecognitionQuery(UserId: owner.Value, JobId: job.Id), Arg.Any<CancellationToken>()).Returns(unavailable
            ? Result.Failure<CompletedFoodRecognitionModel>(new Error("Ai.RecognitionNotReady", "Not ready.", ErrorKind.Conflict))
            : Result.Success(job with {
                Items = [new CompletedFoodRecognitionItemModel(
                new FoodNutritionItemModel("Apple", -1, "g", 52, 0, 0, 14, 2, 0), [])],
            }));
        IRequestHandler<CreateMealCommand, Result<MealModel>> create = Substitute.For<IRequestHandler<CreateMealCommand, Result<MealModel>>>();
        var handler = new CreateMealFromRecognitionCommandHandler(new InlineTransactions(), Substitute.For<IMealRecognitionReceiptRepository>(), reader,
            create, Substitute.For<ICurrentUserAccessService>(), TimeProvider.System);

        Result<RecognizedMealCreationModel> result = await handler.Handle(new CreateMealFromRecognitionCommand(owner.Value, job.Id, now), CancellationToken.None);

        Error error = ResultAssert.Failure(result, unavailable ? "Ai.RecognitionNotReady" : "Meal.InvalidRecognitionResult");
        Assert.Equal(unavailable ? ErrorKind.Conflict : ErrorKind.Validation, error.Kind);
        await create.DidNotReceive().Handle(Arg.Any<CreateMealCommand>(), Arg.Any<CancellationToken>());
    }

    private static CompletedFoodRecognitionModel CreateRecognition(UserId owner, DateTime now, IReadOnlyList<string>? candidates = null) =>
        new(Guid.NewGuid(), owner.Value, Guid.NewGuid(), "Apple", now, [
            new CompletedFoodRecognitionItemModel(
                new FoodNutritionItemModel("Apple", 100, "g", 52, 0.3m, 0.2m, 14, 2.4m, 0),
                candidates ?? ["Яблоко"]),
        ]);

    [ExcludeFromCodeCoverage]
    private sealed class InlineTransactions : IMealRecognitionTransactionRunner {
        public Task LockOperationAsync(Guid recognitionId, CancellationToken cancellationToken) => Task.CompletedTask;

        public Task<T> ExecuteSerializedAsync<T>(UserId userId, Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) => operation(cancellationToken);
        public Task<uint> FlushCreatedMealAsync(MealId mealId, UserId userId, CancellationToken cancellationToken = default) => Task.FromResult(7u);
    }
}
