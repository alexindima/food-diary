namespace FoodDiary.Modules.McpIntegration.Presentation.Admin;

public sealed class AdminMcpLinks(Uri adminOrigin) {
    public Uri Operation(Guid id) => new(adminOrigin, $"/api/admin/mcp/operations/{id:D}");
    public Uri QaAccountOperation(Guid id) => new(adminOrigin, $"/api/admin/mcp/qa-accounts/{id:D}");
    public Uri User(Guid id) => new(adminOrigin, $"/users/{id:D}");
    public Uri InboxMessage(Guid id) => new(adminOrigin, $"/mail-inbox?id={id:D}");
}
