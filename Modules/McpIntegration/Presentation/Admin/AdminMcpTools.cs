using System.ComponentModel;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAccountSupport;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAuditStatus;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpDiaryFeedback;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationConversion;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationStats;
using FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Admin.Contracts.Queries.RunAdminDashboardSmoke;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.McpIntegration.Presentation.Admin;

[McpServerToolType]
public sealed partial class AdminMcpTools(ISender sender, IHttpContextAccessor http, AdminMcpLinks links) {
    private const string LookupTool = "find_user_by_email";
    private const string DeactivateTool = "prepare_user_deactivation";
    private const string PremiumTool = "prepare_manual_premium_extension";
    private const string ApplyPremiumTool = "apply_manual_premium_extension";
    private const string StatusTool = "get_admin_operation_status";
    private const string AccountSupportTool = "get_account_support_summary";
    private const string DiaryFeedbackTool = "find_diary_feedback_candidates";
    private const string RegistrationStatsTool = "get_registration_stats";
    private const string RegistrationConversionTool = "get_registration_conversion";
    private const string AuditStatusTool = "get_production_audit_status";
    private const string DashboardSmokeTool = "run_dashboard_smoke_check";
    private const string PrepareQaAccountTool = "prepare_qa_account_creation";
    private const string QaAccountStatusTool = "get_qa_account_operation_status";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) {
        Converters = { new JsonStringEnumConverter<AdminDashboardSmokeOutcome>() },
    };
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
    [Description("Prepare a manual Premium extension for the resolved user ID. Report existing coverage. Use apply_manual_premium_extension if authorized, otherwise show confirmationUrl.")]
    public Task<CallToolResult> PreparePremiumExtensionAsync(
        Guid userId, string reason,
        [Description("New expiration as an ISO 8601 timestamp with explicit offset, for example 2027-01-31T12:00:00Z.")] string endsAt,
        CancellationToken cancellationToken) =>
        TryParseExpiration(endsAt, out DateTimeOffset expiration)
            ? PrepareAsync(userId, AdminMcpOperationKind.ExtendManualPremium, reason, expiration, cancellationToken)
            : Task.FromResult(Error("Provide an ISO 8601 expiration with an explicit UTC offset."));

    [McpServerTool(Name = ApplyPremiumTool, Title = "Apply manual Premium extension", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [Description("Apply a prepared manual Premium grant without browser approval. Verify the requested user and end first. Retry with the same operationId, userId and endsAt.")]
    public async Task<CallToolResult> ApplyPremiumExtensionAsync(Guid operationId, Guid userId, string endsAt, CancellationToken cancellationToken) {
        if (!TryParseExpiration(endsAt, out DateTimeOffset expiration)) {
            return Error("Provide an ISO 8601 expiration with an explicit UTC offset.");
        }
        var command = new ConfirmAdminMcpOperationCommand(OperatorId, operationId, new ConfirmAdminMcpOperationCommand.PremiumApproval(userId, expiration));
        return OperationReply(await sender.Send(command, cancellationToken));
    }

    private static bool TryParseExpiration(string endsAt, out DateTimeOffset expiration) {
        expiration = default;
        bool hasOffset = endsAt is { Length: >= 20 } && (endsAt[^1] == 'Z' ||
            (endsAt[^6] is '+' or '-' && endsAt[^3] == ':'));
        if (!hasOffset || !DateTimeOffset.TryParseExact(endsAt, ExpirationFormats, CultureInfo.InvariantCulture, DateTimeStyles.None, out expiration)) {
            return false;
        }
        expiration = expiration.AddTicks(-(expiration.Ticks % TimeSpan.TicksPerMicrosecond));
        return true;
    }

    [McpServerTool(Name = StatusTool, Title = "Check admin operation status", ReadOnly = true, OpenWorld = false)]
    [Description("Check whether the operator confirmed the prepared FoodDiary admin operation and return its current status.")]
    public async Task<CallToolResult> GetOperationStatusAsync(Guid operationId, CancellationToken cancellationToken) =>
        OperationReply(await sender.Send(new GetAdminMcpOperationQuery(OperatorId, operationId), cancellationToken));

    [McpServerTool(Name = AccountSupportTool, Title = "Get account support summary", ReadOnly = true, OpenWorld = false)]
    [Description("Find one account by exact email and report account status, email confirmation, and Premium from role, subscription, trial, or manual grant.")]
    public async Task<CallToolResult> GetAccountSupportSummaryAsync(string email, CancellationToken cancellationToken) {
        Result<AdminMcpAccountSupportModel> result = await sender.Send(new GetAdminMcpAccountSupportQuery(OperatorId, email), cancellationToken);
        return result.IsSuccess ? Reply(result.Value) : Error(result.Error.Message);
    }

    [McpServerTool(Name = DiaryFeedbackTool, Title = "Find diary feedback candidates", ReadOnly = true, OpenWorld = false)]
    [Description("Find users eligible for a diary feedback request. Without email, return up to the requested limit of inactive diary users " +
        "with an expired trial, no active subscription and no previous feedback request. With an exact email, inspect that account even " +
        "when it is outside the shortlist. Returns aggregate activity, confirmation eligibility, prior request status and admin links.")]
    public async Task<CallToolResult> FindDiaryFeedbackCandidatesAsync(
        [Description("Optional exact account email. Omit to shortlist eligible users.")] string? email = null,
        [Description("Maximum shortlist size, from 1 to 10. Defaults to 5.")] int limit = 5,
        CancellationToken cancellationToken = default) {
        Result<IReadOnlyList<AdminMcpDiaryFeedbackModel>> result = await sender.Send(
            new GetAdminMcpDiaryFeedbackQuery(OperatorId, email, limit), cancellationToken);
        return result.IsFailure ? Error(result.Error.Message) : Reply(new {
            users = result.Value.Select(user => new {
                user.UserId,
                user.Email,
                user.Language,
                user.IsContactable,
                user.AlreadyRequested,
                user.ExpiredTrialWithoutSubscription,
                user.TrialEndsAtUtc,
                user.LastActiveAtUtc,
                user.DiaryEntryCount,
                user.DiaryActiveDayCount,
                user.LastDiaryEntryAtUtc,
                adminUserUrl = links.User(user.UserId).AbsoluteUri,
            }),
        });
    }

    [McpServerTool(Name = RegistrationStatsTool, Title = "Count account registrations", ReadOnly = true, OpenWorld = false)]
    [Description("Count retained FoodDiary registrations for an inclusive calendar date range, excluding QA accounts created by Admin MCP. Omit dates for today. Return the effective zone and UTC range.")]
    public async Task<CallToolResult> GetRegistrationStatsAsync(
        [Description("First calendar date, YYYY-MM-DD.")] DateOnly? from = null,
        [Description("Last calendar date, YYYY-MM-DD. A single supplied date counts that day.")] DateOnly? to = null,
        [Description("IANA time zone, for example Asia/Tbilisi. Defaults to Asia/Tbilisi.")] string? timeZoneId = null,
        CancellationToken cancellationToken = default) {
        Result<AdminRegistrationStatsModel> result = await sender.Send(new GetAdminRegistrationStatsQuery(from, to, timeZoneId), cancellationToken);
        return result.IsSuccess ? Reply(result.Value) : Error(result.Error.Message);
    }

    [McpServerTool(Name = RegistrationConversionTool, Title = "Report registration and Premium conversion", ReadOnly = true, OpenWorld = false)]
    [Description("Report aggregate counts for retained accounts registered in the inclusive local date range, excluding Admin MCP QA accounts. " +
        "Counts email confirmations, distinct users with a positive completed Premium payment after registration, trial starts, and active manual Premium grants. " +
        "Payments and trial starts are observed through now, even after the registration period. Groups can overlap. " +
        "Paid conversion rate is a fraction from 0 to 1, or null for an empty cohort. Omit dates for today.")]
    public async Task<CallToolResult> GetRegistrationConversionAsync(
        [Description("First registration date, YYYY-MM-DD.")] DateOnly? from = null,
        [Description("Last registration date, YYYY-MM-DD. A single supplied date counts that day.")] DateOnly? to = null,
        [Description("IANA time zone. Defaults to Asia/Tbilisi.")] string? timeZoneId = null,
        [Description("Optional exclusive cutoff for account registration, as an ISO 8601 instant with UTC offset. Later payments can still count.")] DateTimeOffset? registeredBeforeUtc = null,
        CancellationToken cancellationToken = default) {
        Result<AdminRegistrationConversionModel> result = await sender.Send(
            new GetAdminRegistrationConversionQuery(from, to, timeZoneId, registeredBeforeUtc), cancellationToken);
        return result.IsSuccess ? Reply(result.Value) : Error(result.Error.Message);
    }

    [McpServerTool(Name = AuditStatusTool, Title = "Get production audit status", ReadOnly = true, OpenWorld = false)]
    [Description("Report the latest registered production log audit, its coverage, freshness, and finding count.")]
    public async Task<CallToolResult> GetProductionAuditStatusAsync(CancellationToken cancellationToken) =>
        Reply(await sender.Send(new GetAdminMcpAuditStatusQuery(), cancellationToken));

    [McpServerTool(Name = DashboardSmokeTool, Title = "Check test account sign-in and dashboard", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [Description("Run a sign-in, dashboard read, and sign-out on the configured synthetic account. Report each step without returning login credentials or diary data.")]
    public async Task<CallToolResult> RunDashboardSmokeCheckAsync(CancellationToken cancellationToken) =>
        Reply(await sender.Send(new RunAdminDashboardSmokeQuery(), cancellationToken));

    [McpServerTool(Name = PrepareQaAccountTool, Title = "Prepare QA account creation", ReadOnly = false, Destructive = false, OpenWorld = false)]
    [Description("Prepare creation of one regular test account with a server-generated address. Show the confirmationUrl so the operator can confirm it in the FoodDiary admin site.")]
    public async Task<CallToolResult> PrepareQaAccountCreationAsync(CancellationToken cancellationToken) =>
        QaAccountReply(await sender.Send(new PrepareAdminMcpQaAccountCommand(OperatorId), cancellationToken));

    [McpServerTool(Name = QaAccountStatusTool, Title = "Check QA account creation status", ReadOnly = true, OpenWorld = false)]
    [Description("Check whether the operator confirmed test account creation. When complete, return the account link in the admin site.")]
    public async Task<CallToolResult> GetQaAccountOperationStatusAsync(Guid operationId, CancellationToken cancellationToken) =>
        QaAccountReply(await sender.Send(new GetAdminMcpQaAccountQuery(OperatorId, operationId), cancellationToken));

    internal static string? ScopeFor(string name) => name switch {
        LookupTool or StatusTool => AdminMcpAccess.ReadUsersScope,
        DeactivateTool => AdminMcpAccess.DeactivateUserScope,
        PremiumTool => AdminMcpAccess.WritePremiumScope,
        ApplyPremiumTool => AdminMcpAccess.ApplyPremiumScope,
        AccountSupportTool => AdminMcpAccess.ReadSupportScope,
        DiaryFeedbackTool => AdminMcpAccess.ReadFeedbackScope,
        ListInboxMessagesTool or GetInboxMessageTool => AdminMcpAccess.ReadMailScope,
        RegistrationStatsTool or RegistrationConversionTool or AuditStatusTool => AdminMcpAccess.ReadReportsScope,
        DashboardSmokeTool => AdminMcpAccess.RunSmokeScope,
        PrepareQaAccountTool or QaAccountStatusTool => AdminMcpAccess.CreateQaAccountScope,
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

    private CallToolResult QaAccountReply(Result<AdminMcpQaAccountModel> result) {
        if (result.IsFailure) {
            return Error(result.Error.Message);
        }
        AdminMcpQaAccountModel operation = result.Value;
        return Reply(new {
            operation.OperationId,
            status = operation.Status.ToString(),
            operation.Email,
            operation.UserId,
            operation.ExpiresAtUtc,
            operation.AppliedAtUtc,
            confirmationUrl = operation.Status == AdminMcpOperationStatus.Pending ? links.QaAccountOperation(operation.OperationId).AbsoluteUri : null,
            adminUserUrl = operation.UserId is { } id ? links.User(id).AbsoluteUri : null,
        });
    }

    private static CallToolResult Reply<T>(T value) {
        JsonElement json = JsonSerializer.SerializeToElement(value, Json);
        return new CallToolResult { StructuredContent = json, Content = [new TextContentBlock { Text = json.GetRawText() }] };
    }

    private static CallToolResult Error(string message) => new() { IsError = true, Content = [new TextContentBlock { Text = message }] };
}
