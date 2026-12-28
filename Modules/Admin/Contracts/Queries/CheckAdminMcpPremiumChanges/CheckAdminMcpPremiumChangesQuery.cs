using FoodDiary.Mediator;

namespace FoodDiary.Modules.Admin.Contracts.Queries.CheckAdminMcpPremiumChanges;

public sealed record CheckAdminMcpPremiumChangesQuery(Guid OperatorId, long GrantedVersion, long CurrentVersion) : IRequest<bool>;
