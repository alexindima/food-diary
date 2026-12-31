using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using Microsoft.EntityFrameworkCore;
using System.Linq.Expressions;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed partial class DietologistInvitationReadService(ICompositionReadContext context) : IDietologistInvitationReadModelRepository {
    internal static Expression<Func<DietologistInvitation, bool>> EligibleDelegatedClient(ICompositionReadContext context) =>
        invitation => invitation.Status == DietologistInvitationStatus.Accepted &&
            context.Users.AsNoTracking().Any(client => client.Id == invitation.ClientUserId &&
                client.IsActive && client.DeletedAt == null &&
                client.HealthConsentAcceptedAtUtc != null &&
                client.HealthConsentNoticeVersion == PrivacyNoticeVersions.Current);

    private Expression<Func<DietologistInvitation, bool>> EligibleDelegatedClient() => EligibleDelegatedClient(context);

    private IQueryable<DietologistInvitationReadModel> Project(IQueryable<DietologistInvitation> query) =>
        InvitationRows(query).Select(row => row.Model);

    private sealed class InvitationRow {
        public required DietologistInvitationId Id { get; init; }
        public required DateTime? AcceptedAtUtc { get; init; }
        public required UserId ClientId { get; init; }
        public required string? TimeZoneId { get; init; }
        public required bool ShareMeals { get; init; }
        public required DietologistInvitationReadModel Model { get; init; }
    }

    private IQueryable<InvitationRow> InvitationRows(IQueryable<DietologistInvitation> query) =>
        from invitation in query
        join client in context.Users.AsNoTracking() on invitation.ClientUserId equals client.Id
        join candidate in context.Users.AsNoTracking() on invitation.DietologistUserId equals (UserId?)candidate.Id into dietologists
        from dietologist in dietologists.DefaultIfEmpty()
        let clientProfileAvailable = client.IsActive && client.DeletedAt == null
        select new InvitationRow {
            Id = invitation.Id,
            AcceptedAtUtc = invitation.AcceptedAtUtc,
            ClientId = invitation.ClientUserId,
            TimeZoneId = client.Preferences.TimeZoneId,
            ShareMeals = invitation.ShareMeals,
            Model = new DietologistInvitationReadModel(
                invitation.Id.Value,
                invitation.ClientUserId.Value,
                invitation.DietologistUserId.HasValue ? invitation.DietologistUserId!.Value.Value : null,
                invitation.DietologistEmail,
                clientProfileAvailable ? client.Email : null,
                clientProfileAvailable ? client.FirstName : null,
                clientProfileAvailable ? client.LastName : null,
                clientProfileAvailable ? client.ProfileImage : null,
                client.NutritionProfile.BirthDate,
                client.NutritionProfile.Gender,
                client.NutritionProfile.HeightCm,
                client.NutritionProfile.ActivityLevel,
                dietologist == null ? null : dietologist.Email,
                dietologist == null ? null : dietologist.FirstName,
                dietologist == null ? null : dietologist.LastName,
                invitation.Status,
                new DietologistPermissionsReadModel(
                    invitation.ShareMeals,
                    invitation.ShareStatistics,
                    invitation.ShareWeight,
                    invitation.ShareWaist,
                    invitation.ShareGoals,
                    invitation.ShareHydration,
                    invitation.ShareProfile,
                    invitation.ShareFasting),
                invitation.CreatedOnUtc,
                invitation.ExpiresAtUtc,
                invitation.AcceptedAtUtc),
        };

    public async Task<DietologistInvitationReadModel?> GetByIdReadModelAsync(
        DietologistInvitationId id,
        CancellationToken cancellationToken = default) {
        return await Project(context.DietologistInvitations
            .AsNoTracking()
            .Where(i => i.Id == id))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<DietologistInvitationReadModel?> GetByClientAndStatusReadModelAsync(
        UserId clientUserId,
        DietologistInvitationStatus status,
        CancellationToken cancellationToken = default) {
        return await Project(context.DietologistInvitations
            .AsNoTracking()
            .Where(i => i.ClientUserId == clientUserId && i.Status == status))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<DietologistInvitationReadModel?> GetActiveByClientReadModelAsync(
        UserId clientUserId,
        CancellationToken cancellationToken = default) {
        return await GetByClientAndStatusReadModelAsync(
            clientUserId,
            DietologistInvitationStatus.Accepted,
            cancellationToken);
    }

    public Task<DietologistDashboardInvitationReadModel?> GetActiveDashboardInvitationAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) =>
        context.DietologistInvitations.AsNoTracking()
            .Where(EligibleDelegatedClient())
            .Where(i => i.ClientUserId == clientUserId && i.DietologistUserId == dietologistUserId)
            .Where(i => context.Users.AsNoTracking().Any(actor =>
                actor.Id == i.DietologistUserId && actor.IsActive && actor.DeletedAt == null))
            .Select(i => new DietologistDashboardInvitationReadModel(
                i.Id.Value,
                i.ShareMeals,
                i.ShareStatistics,
                i.ShareWeight,
                i.ShareWaist,
                i.ShareGoals,
                i.ShareHydration,
                i.ShareFasting))
            .SingleOrDefaultAsync(cancellationToken);

    public Task<ClientOverviewReadModel?> GetActiveClientOverviewAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken) {
        IQueryable<ClientTask> tasks = context.ClientTasks.AsNoTracking()
            .Where(task => task.ClientUserId == clientUserId && task.DietologistUserId == dietologistUserId);
        return (from invitation in context.DietologistInvitations.AsNoTracking().Where(EligibleDelegatedClient())
                join client in context.Users.AsNoTracking() on invitation.ClientUserId equals client.Id
                where invitation.ClientUserId == clientUserId && invitation.DietologistUserId == dietologistUserId
                where context.Users.AsNoTracking().Any(actor =>
                    actor.Id == invitation.DietologistUserId && actor.IsActive && actor.DeletedAt == null)
                select new ClientOverviewReadModel(
                    invitation.Id.Value,
                    new DietologistPermissionsReadModel(
                        invitation.ShareMeals, invitation.ShareStatistics, invitation.ShareWeight, invitation.ShareWaist,
                        invitation.ShareGoals, invitation.ShareHydration, invitation.ShareProfile, invitation.ShareFasting),
                    client.Preferences.TimeZoneId,
                    tasks.Count(task => task.InvitationId == invitation.Id && task.Status == ClientTaskStatus.Open),
                    tasks.Count(task => task.InvitationId == invitation.Id && task.Status == ClientTaskStatus.Completed)))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<DietologistInvitationReadModel?> GetActiveByClientAndDietologistReadModelAsync(
        UserId clientUserId,
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) {
        return await Project(context.DietologistInvitations.AsNoTracking()
            .Where(EligibleDelegatedClient())
            .Where(i => i.ClientUserId == clientUserId && i.DietologistUserId == dietologistUserId))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyDictionary<UserId, RecommendationRecipientReadModel>> GetActiveRecipientsAsync(
        UserId dietologistUserId,
        IReadOnlyCollection<UserId> clientIds,
        CancellationToken cancellationToken = default) {
        UserId[] ids = [.. clientIds];
        return await context.DietologistInvitations.AsNoTracking()
            .Where(EligibleDelegatedClient())
            .Where(i => i.DietologistUserId == dietologistUserId && Enumerable.Contains(ids, i.ClientUserId))
            .Where(i => context.Users.AsNoTracking().Any(actor =>
                actor.Id == i.DietologistUserId && actor.IsActive && actor.DeletedAt == null))
            .Select(i => new {
                i.ClientUserId,
                i.Id,
                Permissions = new DietologistPermissionsReadModel(
                    i.ShareMeals, i.ShareStatistics, i.ShareWeight, i.ShareWaist,
                    i.ShareGoals, i.ShareHydration, i.ShareProfile, i.ShareFasting),
            })
            .ToDictionaryAsync(i => i.ClientUserId, i => new RecommendationRecipientReadModel(i.Id, i.Permissions), cancellationToken);
    }

    public async Task<IReadOnlyList<DietologistInvitationReadModel>> GetActiveByDietologistReadModelsAsync(
        UserId dietologistUserId,
        CancellationToken cancellationToken = default) {
        return await Project(context.DietologistInvitations.AsNoTracking()
            .Where(EligibleDelegatedClient())
            .Where(i => i.DietologistUserId == dietologistUserId)
            .OrderByDescending(i => i.AcceptedAtUtc))
            .ToListAsync(cancellationToken);
    }
}
