using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Persistence;

public sealed class DietologistInvitationRepository(DietologistDbContext context, IDietologistInvitationReadModelRepository readModels) : IDietologistInvitationRepository {
    public async Task<DietologistInvitation?> GetForResponseAsync(DietologistInvitationId id, CancellationToken cancellationToken) {
        // The client is immutable. Do not track the invitation until after any concurrent transition has committed.
        UserId? client = await context.DietologistInvitations.AsNoTracking()
            .Where(i => i.Id == id)
            .Select(i => (UserId?)i.ClientUserId)
            .SingleOrDefaultAsync(cancellationToken);
        if (client is null) {
            return null;
        }
        await LockClientAsync(client.Value, cancellationToken);
        return await GetByIdAsync(id, asTracking: true, cancellationToken);
    }

    public async Task<DietologistInvitationStatus?> PrepareForInvitationAsync(
        UserId clientUserId, DateTime nowUtc, CancellationToken cancellationToken) {
        await LockClientAsync(clientUserId, cancellationToken);
        // Release the unique slot before inserting a replacement, inside the creation transaction.
        await context.DietologistInvitations
            .Where(i => i.ClientUserId == clientUserId && i.Status == DietologistInvitationStatus.Pending && i.ExpiresAtUtc <= nowUtc)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, DietologistInvitationStatus.Expired)
                .SetProperty(i => i.ModifiedOnUtc, nowUtc), cancellationToken);
        return await OpenForClient(clientUserId).AsNoTracking()
            .Select(i => (DietologistInvitationStatus?)i.Status)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<DietologistInvitation>> GetOpenForUpdateAsync(UserId clientUserId, CancellationToken cancellationToken) {
        await LockClientAsync(clientUserId, cancellationToken);
        return await OpenForClient(clientUserId).AsTracking().ToListAsync(cancellationToken);
    }

    private IOrderedQueryable<DietologistInvitation> OpenForClient(UserId clientUserId) =>
        context.DietologistInvitations.Where(i => i.ClientUserId == clientUserId &&
            (i.Status == DietologistInvitationStatus.Pending || i.Status == DietologistInvitationStatus.Accepted))
            .OrderByDescending(i => i.Status == DietologistInvitationStatus.Accepted);

    public async Task LockClientAsync(UserId clientUserId, CancellationToken cancellationToken) {
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Invitation changes require an active transaction.");
        }
        // Serialize even when there is no existing row to lock. Read state only after acquiring the lock.
        string key = $"dietologist:invitation:{clientUserId.Value:N}";
        await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
    }

    public Task<DietologistInvitationReadModel?> GetByIdReadModelAsync(
        DietologistInvitationId id,
        CancellationToken cancellationToken = default) =>
        readModels.GetByIdReadModelAsync(id, cancellationToken);

    public async Task<DietologistInvitation?> GetByIdAsync(
        DietologistInvitationId id,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        IQueryable<DietologistInvitation> query = context.DietologistInvitations;

        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return await query
            .FirstOrDefaultAsync(i => i.Id == id, cancellationToken);
    }

    public async Task<DietologistInvitation?> GetByClientAndStatusAsync(
        UserId clientUserId,
        DietologistInvitationStatus status,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        IQueryable<DietologistInvitation> query = context.DietologistInvitations;

        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return await query
            .FirstOrDefaultAsync(i => i.ClientUserId == clientUserId && i.Status == status, cancellationToken);
    }

    public Task<DietologistInvitationReadModel?> GetByClientAndStatusReadModelAsync(
        UserId clientUserId,
        DietologistInvitationStatus status,
        CancellationToken cancellationToken = default) =>
        readModels.GetByClientAndStatusReadModelAsync(clientUserId, status, cancellationToken);

    public Task<DietologistInvitationReadModel?> GetActiveByClientReadModelAsync(
        UserId clientUserId,
        CancellationToken cancellationToken = default) =>
        readModels.GetActiveByClientReadModelAsync(clientUserId, cancellationToken);

    public async Task<DietologistInvitation?> GetActiveByClientAsync(
        UserId clientUserId,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        return await GetByClientAndStatusAsync(clientUserId, DietologistInvitationStatus.Accepted, asTracking, cancellationToken);
    }

    public Task<DietologistDashboardInvitationReadModel?> GetActiveDashboardInvitationAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) =>
        readModels.GetActiveDashboardInvitationAsync(clientUserId, dietologistUserId, cancellationToken);

    public Task<DietologistInvitationReadModel?> GetActiveByClientAndDietologistReadModelAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) =>
        readModels.GetActiveByClientAndDietologistReadModelAsync(clientUserId, dietologistUserId, cancellationToken);

    public async Task<DietologistInvitation?> GetActiveByClientAndDietologistAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) {
        return await context.DietologistInvitations
            .AsNoTracking()
            .FirstOrDefaultAsync(i =>
                i.ClientUserId == clientUserId
                && i.DietologistUserId == dietologistUserId
                && i.Status == DietologistInvitationStatus.Accepted,
                cancellationToken);
    }

    public Task<IReadOnlyList<DietologistInvitationReadModel>> GetActiveByDietologistReadModelsAsync(
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) =>
        readModels.GetActiveByDietologistReadModelsAsync(dietologistUserId, cancellationToken);

    public Task<IReadOnlyList<DietologistInvitationReadModel>> GetActiveByDietologistPageReadModelsAsync(
        UserId dietologistUserId,
        int page,
        int limit,
        CancellationToken cancellationToken = default) =>
        readModels.GetActiveByDietologistPageReadModelsAsync(dietologistUserId, page, limit, cancellationToken);

    public async Task<IReadOnlyList<DietologistInvitation>> GetActiveByDietologistAsync(
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) {
        return await context.DietologistInvitations
            .AsNoTracking()
            .Where(i => i.DietologistUserId == dietologistUserId && i.Status == DietologistInvitationStatus.Accepted)
            .OrderByDescending(i => i.AcceptedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<bool> HasActiveRelationshipAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) {
        return await context.DietologistInvitations
            .AnyAsync(i =>
                i.ClientUserId == clientUserId
                && i.DietologistUserId == dietologistUserId
                && i.Status == DietologistInvitationStatus.Accepted,
                cancellationToken);
    }

    public async Task<DietologistInvitation> AddAsync(
        DietologistInvitation invitation, CancellationToken cancellationToken = default) {
        await context.DietologistInvitations.AddAsync(invitation, cancellationToken);
        return invitation;
    }

    public async Task UpdateAsync(
        DietologistInvitation invitation, CancellationToken cancellationToken = default) {
        EntityEntry<DietologistInvitation> entry = context.Entry(invitation);
        if (entry.State == EntityState.Detached) {
            DietologistInvitation? existing = await context.DietologistInvitations
                .FirstOrDefaultAsync(i => i.Id == invitation.Id, cancellationToken) ?? throw new DbUpdateConcurrencyException(
                    $"Dietologist invitation '{invitation.Id.Value}' was not found while updating.");
            context.Entry(existing).CurrentValues.SetValues(invitation);
        }
        await Task.CompletedTask;
    }

}
