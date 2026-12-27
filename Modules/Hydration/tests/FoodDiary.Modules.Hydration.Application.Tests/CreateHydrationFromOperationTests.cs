using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Modules.Hydration.Application.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Hydration.Application.Commands.CreateHydrationFromOperation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Hydration.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class CreateHydrationFromOperationTests {
    [Theory]
    [InlineData("access")]
    [InlineData("amount")]
    [InlineData("operation")]
    [InlineData("timestamp")]
    public async Task InvalidInput_DoesNotReadOrWriteReceipts(string scenario) {
        var owner = new UserId(Guid.NewGuid());
        IHydrationEntryWriteRepository entries = Substitute.For<IHydrationEntryWriteRepository>();
        IHydrationOperationReceiptRepository receipts = Substitute.For<IHydrationOperationReceiptRepository>();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        if (string.Equals(scenario, "access", StringComparison.Ordinal)) {
            access.EnsureCanAccessAsync(owner, Arg.Any<CancellationToken>()).Returns(new Error("User.Denied", "Denied"));
        }
        Guid operation = string.Equals(scenario, "operation", StringComparison.Ordinal) ? Guid.Empty : Guid.NewGuid();
        DateTime timestamp = string.Equals(scenario, "timestamp", StringComparison.Ordinal) ? DateTime.SpecifyKind(DateTime.UtcNow, DateTimeKind.Unspecified) : DateTime.UtcNow;
        int amount = string.Equals(scenario, "amount", StringComparison.Ordinal) ? 0 : 250;

        IAchievementEvaluationOutbox evaluations = Substitute.For<IAchievementEvaluationOutbox>();
        Result<HydrationOperationModel> result = await new CreateHydrationFromOperationCommandHandler(
            entries, receipts, access, new InlineHydrationTransactionRunner(), evaluations)
            .Handle(new CreateHydrationFromOperationCommand(owner.Value, operation, timestamp, amount), CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Empty(receipts.ReceivedCalls());
        Assert.Empty(entries.ReceivedCalls());
        Assert.Empty(evaluations.ReceivedCalls());
    }

    [Fact]
    public async Task NewOperation_StagesWaterAndReceiptTogether() {
        var owner = new UserId(Guid.NewGuid());
        var operationId = Guid.NewGuid();
        DateTime timestamp = new(2026, 9, 12, 12, 0, 0, DateTimeKind.Utc);
        IHydrationEntryWriteRepository entries = Substitute.For<IHydrationEntryWriteRepository>();
        IHydrationOperationReceiptRepository receipts = Substitute.For<IHydrationOperationReceiptRepository>();
        IAchievementEvaluationOutbox evaluations = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new CreateHydrationFromOperationCommandHandler(
            entries, receipts, Substitute.For<ICurrentUserAccessService>(), new InlineHydrationTransactionRunner(), evaluations);

        Result<HydrationOperationModel> result = await handler.Handle(new CreateHydrationFromOperationCommand(owner.Value, operationId, timestamp, 250), CancellationToken.None);

        Assert.True(result.IsSuccess);
        await evaluations.Received(1).EnqueueAsync(owner, CancellationToken.None);
        await entries.Received(1).AddAsync(Arg.Is<HydrationEntry>(entry => entry.Id.Value == result.Value.EntryId && entry.AmountMl == 250 && entry.Timestamp == timestamp), Arg.Any<CancellationToken>());
        await receipts.Received(1).AddAsync(Arg.Is<HydrationOperationReceipt>(receipt => receipt.EntryId.Value == result.Value.EntryId && receipt.OperationId == operationId), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(250, true)]
    [InlineData(500, false)]
    public async Task Replay_ReturnsOriginalEntryOrConflictWithoutAddingWater(int amount, bool matches) {
        var owner = new UserId(Guid.NewGuid());
        var operationId = Guid.NewGuid();
        DateTime timestamp = new(2026, 9, 12, 12, 0, 0, DateTimeKind.Utc);
        var entry = HydrationEntry.Create(owner, timestamp, 250);
        var receipt = HydrationOperationReceipt.Create(operationId, entry);
        IHydrationEntryWriteRepository entries = Substitute.For<IHydrationEntryWriteRepository>();
        IHydrationOperationReceiptRepository receipts = Substitute.For<IHydrationOperationReceiptRepository>();
        receipts.FindAsync(owner, operationId, Arg.Any<CancellationToken>()).Returns(receipt);
        IAchievementEvaluationOutbox evaluations = Substitute.For<IAchievementEvaluationOutbox>();
        var handler = new CreateHydrationFromOperationCommandHandler(
            entries, receipts, Substitute.For<ICurrentUserAccessService>(), new InlineHydrationTransactionRunner(), evaluations);

        Result<HydrationOperationModel> result = await handler.Handle(new CreateHydrationFromOperationCommand(owner.Value, operationId, timestamp, amount), CancellationToken.None);

        Assert.Equal(matches, result.IsSuccess);
        Assert.Empty(evaluations.ReceivedCalls());
        if (matches) {
            Assert.Equal(entry.Id.Value, result.Value.EntryId);
        } else {
            Assert.Equal("Hydration.OperationConflict", result.Error.Code);
        }
        await entries.DidNotReceive().AddAsync(Arg.Any<HydrationEntry>(), Arg.Any<CancellationToken>());
        await receipts.DidNotReceive().AddAsync(Arg.Any<HydrationOperationReceipt>(), Arg.Any<CancellationToken>());
    }
    [ExcludeFromCodeCoverage]
    private sealed class InlineHydrationTransactionRunner : IHydrationOperationTransactionRunner {
        public Task<T> ExecuteSerializedAsync<T>(UserId userId, Guid operationId, Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) => operation(cancellationToken);
    }
}
