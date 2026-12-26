using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.AdminOperations.Commands.CleanupAdminMcpDrafts;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

public sealed class AdminMcpDraftCleanupTests {
    [Theory]
    [InlineData(5, 5, 10)]
    [InlineData(2, 5, 2)]
    [InlineData(5, 1, 6)]
    public async Task Cleanup_StopsAtMaximumBatchesOrShortBatch(int firstBatch, int secondBatch, int expected) {
        IAdminMcpOperationRepository operations = Substitute.For<IAdminMcpOperationRepository>();
        var cutoff = new DateTimeOffset(2026, 11, 28, 3, 45, 0, TimeSpan.Zero);
        operations.DeleteExpiredDraftBatchAsync(cutoff, 5, CancellationToken.None).Returns(firstBatch, secondBatch);
        var handler = new CleanupAdminMcpDraftsCommandHandler(operations);

        int deleted = await handler.Handle(new CleanupAdminMcpDraftsCommand(cutoff.ToOffset(TimeSpan.FromHours(4)), 5, 2), CancellationToken.None);

        Assert.Equal(expected, deleted);
        await operations.Received(firstBatch < 5 ? 1 : 2).DeleteExpiredDraftBatchAsync(cutoff, 5, CancellationToken.None);
    }
}
