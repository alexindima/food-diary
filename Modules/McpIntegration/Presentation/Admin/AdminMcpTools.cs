using System.ComponentModel;
using System.Globalization;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.McpIntegration.Presentation.Admin;

[McpServerToolType]
public sealed class AdminMcpTools(ISender sender, IHttpContextAccessor http, AdminMcpLinks links) {
    private const string LookupTool = "find_user_by_email";
    private const string DeactivateTool = "prepare_user_deactivation";
    private const string PremiumTool = "prepare_manual_premium_extension";
    private const string StatusTool = "get_admin_operation_status";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string[] ExpirationFormats = ["yyyy-MM-dd'T'HH:mm:ssK", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK"];

    [McpServerTool(Name = LookupTool, Title = "Find user by exact email", ReadOnly = true, OpenWorld = false)]
    [Description("Find a FoodDiary account by exact email and return its ID, status, and manual Premium expiration.")]
    public async Task<CallToolResult> FindUserAsync(string email, CancellationToken cancellationToken) {
        Result<AdminMcpUserModel> result = await sender.Send(new LookupAdminMcpUserQuery(OperatorId, email), cancellationToken);
        return result.IsSuccess ? Reply(result.Value) : Error(result.Error.Message);
    }

    [McpServerTool(Name = DeactivateTool, Title = "Prepare account deactivation", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [Description("Prepare a single account deactivation for the resolved user ID. Show the returned confirmationUrl to the operator so they can confirm it in the FoodDiary admin site.")]
    public Task<CallToolResult> PrepareDeactivationAsync(Guid userId, string reason, CancellationToken cancellationToken) =>
        PrepareAsync(userId, AdminMcpOperationKind.DeactivateAccount, reason, expiration: null, cancellationToken);

    [McpServerTool(Name = PremiumTool, Title = "Prepare manual Premium extension", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [Description("Prepare a manual Premium extension for the resolved user ID. Show the confirmationUrl and report if assigned Premium already covers the requested date.")]
    public Task<CallToolResult> PreparePremiumExtensionAsync(
        Guid userId, string reason,
        [Description("New expiration as an ISO 8601 timestamp with explicit offset, for example 2027-01-31T12:00:00Z.")] string endsAt,
        CancellationToken cancellationToken) {
        bool hasOffset = endsAt is { Length: >= 20 } && (endsAt[^1] == 'Z' ||
            (endsAt[^6] is '+' or '-' && endsAt[^3] == ':'));
        return hasOffset && DateTimeOffset.TryParseExact(endsAt, ExpirationFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out DateTimeOffset expiration)
            ? PrepareAsync(userId, AdminMcpOperationKind.ExtendManualPremium, reason, expiration, cancellationToken)
            : Task.FromResult(Error("Provide an ISO 8601 expiration with an explicit UTC offset."));
    }

    [McpServerTool(Name = StatusTool, Title = "Check admin operation status", ReadOnly = true, OpenWorld = false)]
    [Description("Check whether the operator confirmed the prepared FoodDiary admin operation and return its current status.")]
    public async Task<CallToolResult> GetOperationStatusAsync(Guid operationId, CancellationToken cancellationToken) =>
        OperationReply(await sender.Send(new GetAdminMcpOperationQuery(OperatorId, operationId), cancellationToken));

    internal static string? ScopeFor(string name) => name switch {
        LookupTool or StatusTool => AdminMcpAccess.ReadUsersScope,
        DeactivateTool => AdminMcpAccess.DeactivateUserScope,
        PremiumTool => AdminMcpAccess.WritePremiumScope,
        _ => null,
    };

    private Guid OperatorId => http.HttpContext?.Features.Get<AdminMcpOperator>()?.Id ??
        throw new InvalidOperationException("An authenticated FoodDiary admin MCP session is required.");

    private async Task<CallToolResult> PrepareAsync(Guid userId, AdminMcpOperationKind kind, string reason,
        DateTimeOffset? expiration, CancellationToken cancellationToken) =>
        OperationReply(await sender.Send(new PrepareAdminMcpOperationCommand(OperatorId, userId, kind, reason, expiration), cancellationToken));

    private CallToolResult OperationReply(Result<AdminMcpOperationModel> result) {
        if (result.IsFailure) {
            return Error(result.Error.Message);
        }
        AdminMcpOperationModel operation = result.Value;
        return Reply(new {
            operation.OperationId,
            kind = operation.Kind.ToString(),
            status = operation.Status.ToString(),
            operation.Target,
            operation.Reason,
            operation.PremiumEndsAtUtc,
            operation.AssignedPremiumAlreadyCoversRequestedEnd,
            operation.ExpiresAtUtc,
            operation.AppliedAtUtc,
            confirmationUrl = operation.Status == AdminMcpOperationStatus.Pending ? links.Operation(operation.OperationId).AbsoluteUri : null,
        });
    }

    private static CallToolResult Reply<T>(T value) {
        JsonElement json = JsonSerializer.SerializeToElement(value, Json);
        return new CallToolResult { StructuredContent = json, Content = [new TextContentBlock { Text = json.GetRawText() }] };
    }

    private static CallToolResult Error(string message) => new() { IsError = true, Content = [new TextContentBlock { Text = message }] };
}
