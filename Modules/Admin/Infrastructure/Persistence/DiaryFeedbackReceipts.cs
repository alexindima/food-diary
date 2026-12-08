using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.Infrastructure.Persistence;

internal sealed class DiaryFeedbackReceipts(AdminDbContext context) : IDiaryFeedbackReceipts {
    public Task<bool> ContainsAsync(UserId userId, CancellationToken cancellationToken) =>
        context.DiaryFeedbackReceipts.AnyAsync(receipt => receipt.UserId == userId, cancellationToken);

    public async Task<IReadOnlyList<UserId>> GetRequestedUserIdsAsync(IReadOnlyList<UserId> userIds, CancellationToken cancellationToken) =>
        await context.DiaryFeedbackReceipts.AsNoTracking()
            .Where(receipt => userIds.Contains(receipt.UserId))
            .Select(receipt => receipt.UserId)
            .ToListAsync(cancellationToken);

    public async Task<bool> TryRecordAsync(UserId userId, DateTime queuedAtUtc, CancellationToken cancellationToken) {
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Diary feedback requires a transaction shared with the email outbox.");
        }

        int inserted = await context.Database.ExecuteSqlAsync($"""
            INSERT INTO "DiaryFeedbackReceipts" ("UserId", "QueuedAtUtc")
            VALUES ({userId.Value}, {queuedAtUtc})
            ON CONFLICT ("UserId") DO NOTHING
            """, cancellationToken);
        return inserted == 1;
    }
}
