using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAuditStatus;

public sealed record GetAdminMcpAuditStatusQuery : IRequest<AdminMcpAuditStatusModel>;
