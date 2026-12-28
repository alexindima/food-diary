using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Contracts.Queries.CheckAdminMcpPremiumChanges;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Queries.CheckAdminMcpPremiumChanges;

public sealed class CheckAdminMcpPremiumChangesQueryHandler(IAdminMcpOperationRepository operations)
    : IRequestHandler<CheckAdminMcpPremiumChangesQuery, bool> {
    public async Task<bool> Handle(CheckAdminMcpPremiumChangesQuery request, CancellationToken cancellationToken) {
        if (request.OperatorId == Guid.Empty || request.GrantedVersion < 0 || request.CurrentVersion <= request.GrantedVersion) {
            return false;
        }

        // An applied extension advances the user's version once. A gap requires fresh consent.
        long changes = await operations.CountSelfPremiumVersionsAsync(
            new UserId(request.OperatorId), request.GrantedVersion, request.CurrentVersion, cancellationToken);
        return changes == request.CurrentVersion - request.GrantedVersion;
    }
}
