using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAuditStatus;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpAuditStatus;

public sealed class GetAdminMcpAuditStatusQueryHandler(IAdminBugReportReader reader)
    : IRequestHandler<GetAdminMcpAuditStatusQuery, AdminMcpAuditStatusModel> {
    public async Task<AdminMcpAuditStatusModel> Handle(GetAdminMcpAuditStatusQuery request, CancellationToken cancellationToken) {
        AdminBugReportPage page = await reader.GetPageAsync(
            new AdminBugReportFilter(Page: 1, Limit: 1, FromUtc: null, ToUtc: null, Status: null, Search: null, Id: null, Source: "logs"),
            cancellationToken);
        AdminAuditRunSummary? audit = page.LatestAudit;
        return new AdminMcpAuditStatusModel(
            page.IsConfigured, audit?.Status, audit?.FromUtc, audit?.ToUtc, audit?.CompletedAtUtc,
            audit?.LastSuccessfulAtUtc, audit?.FindingCount, audit?.IsStale);
    }
}
