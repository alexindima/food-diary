using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

[ExcludeFromCodeCoverage]
internal static class TransactionWait {
    // Only the test writer holds an explicit transaction across two workers. Leave the production
    // retry strategy enabled on every command dispatched through the host.
    public static FoodDiaryDbContext CreateWriter(FoodDiaryDbContext scoped) =>
        new(new DbContextOptionsBuilder<FoodDiaryDbContext>().UseNpgsql(scoped.Database.GetDbConnection()).Options);

    // Observe a waiter on this transaction rather than relying on how quickly another worker starts.
    public static async Task<bool> ObserveAsync(FoodDiaryDbContext db, Task operation, CancellationToken cancellationToken) {
        while (!operation.IsCompleted) {
            if (await db.Database.SqlQueryRaw<bool>("""
                SELECT EXISTS (
                    SELECT FROM pg_locks waiting JOIN pg_locks held USING (transactionid)
                    WHERE held.pid = pg_backend_pid() AND held.granted AND NOT waiting.granted
                ) AS "Value"
                """).SingleAsync(cancellationToken)) {
                return true;
            }
            await Task.Delay(20, cancellationToken);
        }

        return false;
    }
}
