using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IClientTaskReadModelRepository {
    Task<IReadOnlyList<ClientTaskReadModel>> GetPreviewAsync(
        UserId dietologistUserId, UserId clientUserId, DietologistInvitationId invitationId,
        int limit, CancellationToken cancellationToken);

    Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
        UserId clientUserId,
        int page,
        int limit,
        ClientTaskFilter? filter,
        CancellationToken cancellationToken) =>
        filter is null ? GetByClientAsync(clientUserId, page, limit, cancellationToken) : throw new NotSupportedException();

    Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
        UserId clientUserId,
        CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();

    async Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
        UserId clientUserId,
        int page,
        int limit,
        CancellationToken cancellationToken = default) =>
        (await GetByClientAsync(clientUserId, cancellationToken)).Skip((page - 1) * limit).Take(limit).ToList();

    Task<IReadOnlyList<ClientTaskReadModel>> GetByDietologistAndClientAsync(
        UserId dietologistUserId,
        UserId clientUserId,
        CancellationToken cancellationToken = default) =>
        throw new NotSupportedException();

    Task<IReadOnlyList<ClientTaskReadModel>> GetFilteredForDietologistAsync(
        UserId dietologistUserId, UserId clientUserId, ClientTaskFilter filter, int page, int limit, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    async Task<IReadOnlyList<ClientTaskReadModel>> GetByDietologistAndClientAsync(
        UserId dietologistUserId,
        UserId clientUserId,
        int page,
        int limit,
        CancellationToken cancellationToken = default) =>
        (await GetByDietologistAndClientAsync(dietologistUserId, clientUserId, cancellationToken))
            .Skip((page - 1) * limit).Take(limit).ToList();
}
