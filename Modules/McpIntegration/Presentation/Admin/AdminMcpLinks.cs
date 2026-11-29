namespace FoodDiary.Modules.McpIntegration.Presentation.Admin;

public sealed class AdminMcpLinks(Uri adminOrigin) {
    public Uri Operation(Guid id) => new(adminOrigin, $"/api/admin/mcp/operations/{id:D}");
}
