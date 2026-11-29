using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.Infrastructure.Persistence;

internal sealed class AdminMcpQaAccountRepository(AdminDbContext context) : IAdminMcpQaAccountRepository {
    private const long ProvisioningLockKey = 0x4644_4144_4d43_5051;

    public async Task<IReadOnlyList<AdminMcpQaAccount>> LockProvisioningSlotsAsync(CancellationToken cancellationToken) {
        // The transaction lock also serializes provisioning while the slot pool is empty.
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("QA account provisioning requires an active transaction.");
        }
        await context.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({ProvisioningLockKey})", cancellationToken);
        return await context.AdminMcpQaAccounts.FromSqlRaw("""
            SELECT * FROM "AdminMcpQaAccounts" ORDER BY "Slot" FOR UPDATE
            """).AsTracking().ToListAsync(cancellationToken);
    }

    public async Task AddAsync(AdminMcpQaAccount account, CancellationToken cancellationToken) =>
        await context.AdminMcpQaAccounts.AddAsync(account, cancellationToken);

    public Task<AdminMcpQaAccountReadModel?> FindAsync(UserId actorUserId, Guid operationId, CancellationToken cancellationToken) =>
        context.AdminMcpQaAccounts.AsNoTracking()
            .Where(account => account.OperationId == operationId && account.ActorUserId == actorUserId)
            .Select(static account => new AdminMcpQaAccountReadModel(account.OperationId, account.Email, account.UserId,
                account.ExpiresAtUtc, account.AppliedAtUtc))
            .SingleOrDefaultAsync(cancellationToken);

    public Task<AdminMcpQaAccount?> FindForConfirmationAsync(UserId actorUserId, Guid operationId, CancellationToken cancellationToken) =>
        context.AdminMcpQaAccounts.FromSqlInterpolated($"""
            SELECT * FROM "AdminMcpQaAccounts" WHERE "OperationId" = {operationId} AND "ActorUserId" = {actorUserId.Value} FOR UPDATE
            """).AsTracking().SingleOrDefaultAsync(cancellationToken);
}
