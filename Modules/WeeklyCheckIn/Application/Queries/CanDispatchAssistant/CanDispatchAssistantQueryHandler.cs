using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Queries.CanDispatchAssistant;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.CanDispatchAssistant;

public sealed class CanDispatchAssistantQueryHandler(IAssistantReader reader, IUserAssistantAccess profiles,
    ISender sender, TimeProvider clock) : IRequestHandler<CanDispatchAssistantQuery, bool> {
    public async Task<bool> Handle(CanDispatchAssistantQuery request, CancellationToken cancellationToken) {
        if (request.OperationId == Guid.Empty || !await AssistantFeature.IsEnabledAsync(sender, request.Owner, cancellationToken)) {
            return false;
        }
        var owner = (UserId)request.Owner;
        UserAssistantAccess? profile = await profiles.ReadAsync(owner, cancellationToken);
        AssistantReadRow? row = await reader.ReadAsync(owner, cancellationToken);
        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (profile?.Eligible(now) != true || row is null || !AssistantContent.Load(row.Content, profile).Accepted(profile)) {
            return false;
        }
        var quota = AssistantAllowance.Load(row.Allowance);
        return quota.Pending == request.OperationId && quota.Expires > now && quota.MonthEnd > now &&
            quota.Trial == !profile.Premium && quota.PeriodEnd > now;
    }
}
