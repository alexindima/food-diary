using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

/// <summary>Grants only the dietologist role as part of an accepted invitation.</summary>
public interface IDietologistRoleGrant {
    [RequiresTransaction]
    Task GrantAsync(UserId userId, CancellationToken cancellationToken);
}
