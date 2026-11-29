using System.Security.Claims;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Presentation.Responses;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Security;
using FoodDiary.Results;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using HttpResults = Microsoft.AspNetCore.Http.Results;

namespace FoodDiary.Modules.Admin.Presentation.Extensions;

public static class AdminMcpConfirmationEndpoints {
    private const string OperationRoute = "/api/admin/mcp/operations/{operationId:guid}";
    private const string QaAccountRoute = "/api/admin/mcp/qa-accounts/{operationId:guid}";
    private static readonly AuthorizationPolicy AdminPolicy = new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .RequireRole(PresentationRoleNames.Admin)
        .Build();

    public static IEndpointRouteBuilder MapAdminMcpConfirmation(
        this IEndpointRouteBuilder endpoints, Uri adminOrigin, string browserScheme, Guid operatorUserId) {
        MapConfirmation(endpoints, OperationRoute, adminOrigin, browserScheme, operatorUserId, isQaAccount: false);
        MapConfirmation(endpoints, QaAccountRoute, adminOrigin, browserScheme, operatorUserId, isQaAccount: true);
        return endpoints;
    }

    private static void MapConfirmation(IEndpointRouteBuilder endpoints, string route, Uri adminOrigin, string browserScheme, Guid operatorUserId, bool isQaAccount) =>
        endpoints.MapMethods(route, [HttpMethods.Get, HttpMethods.Post],
                (Guid operationId, HttpContext context, IAuthorizationService authorization, IAntiforgery antiforgery, ISender sender) =>
                    HandleAsync(operationId, context, authorization, antiforgery, sender, browserScheme, operatorUserId, isQaAccount))
            .RequireHost(adminOrigin.Authority)
            .WithMetadata(new ConfirmationForm(), new BlockImpersonatedAccessAttribute())
            .ExcludeFromDescription()
            .AllowAnonymous();

    public static IResult ConcurrentChange(HttpContext context) {
        SetPageHeaders(context);
        var page = AdminMcpConfirmationPage.ForRequest(context);
        return Page(page.ConcurrentChange(context.Request.Path.ToString()), StatusCodes.Status409Conflict);
    }

    private static void SetPageHeaders(HttpContext context) {
        context.Response.Headers.CacheControl = "no-store";
        context.Response.Headers["Referrer-Policy"] = "strict-origin";
        context.Response.Headers.ContentSecurityPolicy = AdminMcpConfirmationPage.ContentSecurityPolicy;
    }

    private static async Task<IResult> HandleAsync(
        Guid operationId, HttpContext context, IAuthorizationService authorization, IAntiforgery antiforgery, ISender sender,
        string browserScheme, Guid operatorUserId, bool isQaAccount) {
        SetPageHeaders(context);
        var page = AdminMcpConfirmationPage.ForRequest(context);

        bool browserSession = context.User.Identity?.IsAuthenticated == true &&
            string.Equals(context.User.Identity.AuthenticationType, browserScheme, StringComparison.Ordinal);
        if (!browserSession || !Guid.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out Guid actorUserId) || actorUserId == Guid.Empty) {
            return Page(page.SignIn(), StatusCodes.Status401Unauthorized);
        }
        if (actorUserId != operatorUserId || !(await authorization.AuthorizeAsync(context.User, context, AdminPolicy)).Succeeded) {
            return Page(page.SignIn(), StatusCodes.Status403Forbidden);
        }

        if (HttpMethods.IsGet(context.Request.Method)) {
            return isQaAccount
                ? await ReviewQaAccountAsync(operationId, actorUserId, context, antiforgery, sender, page)
                : await ReviewOperationAsync(operationId, actorUserId, context, antiforgery, sender, page);
        }

        if (!await ConfirmedFormAsync(context, antiforgery)) {
            return Page(page.InvalidForm(), StatusCodes.Status400BadRequest);
        }
        Result receipt = isQaAccount
            ? await sender.Send(new ConfirmAdminMcpQaAccountCommand(actorUserId, operationId), context.RequestAborted)
            : await sender.Send(new ConfirmAdminMcpOperationCommand(actorUserId, operationId), context.RequestAborted);
        if (receipt.IsFailure) {
            return receipt.Error.Kind == ErrorKind.NotFound
                ? Page(page.Unavailable(), StatusCodes.Status404NotFound)
                : Page(page.InvalidForm(), StatusCodes.Status409Conflict);
        }

        context.Response.Headers.Location = context.Request.Path.ToString();
        return HttpResults.StatusCode(StatusCodes.Status303SeeOther);
    }

    private static async Task<IResult> ReviewOperationAsync(Guid operationId, Guid actorUserId, HttpContext context,
        IAntiforgery antiforgery, ISender sender, AdminMcpConfirmationPage page) {
        Result<AdminMcpOperationModel> operation = await sender.Send(
            new GetAdminMcpOperationQuery(actorUserId, operationId), context.RequestAborted);
        if (operation.IsFailure) {
            return Page(page.Unavailable(), StatusCodes.Status404NotFound);
        }
        AntiforgeryTokenSet? tokens = operation.Value.Status == AdminMcpOperationStatus.Pending
            ? antiforgery.GetAndStoreTokens(context) : null;
        return Page(page.Review(operation.Value, tokens));
    }

    private static async Task<IResult> ReviewQaAccountAsync(Guid operationId, Guid actorUserId, HttpContext context,
        IAntiforgery antiforgery, ISender sender, AdminMcpConfirmationPage page) {
        Result<AdminMcpQaAccountModel> operation = await sender.Send(
            new GetAdminMcpQaAccountQuery(actorUserId, operationId), context.RequestAborted);
        if (operation.IsFailure) {
            return Page(page.Unavailable(), StatusCodes.Status404NotFound);
        }
        AntiforgeryTokenSet? tokens = operation.Value.Status == AdminMcpOperationStatus.Pending
            ? antiforgery.GetAndStoreTokens(context) : null;
        return Page(page.ReviewQaAccount(operation.Value, tokens));
    }

    private static async Task<bool> ConfirmedFormAsync(HttpContext context, IAntiforgery antiforgery) {
        if (!context.Request.HasFormContentType) {
            return false;
        }
        try {
            await antiforgery.ValidateRequestAsync(context);
        } catch (AntiforgeryValidationException) {
            return false;
        }
        IFormCollection form = await context.Request.ReadFormAsync(context.RequestAborted);
        return form[AdminMcpConfirmationPage.DecisionField].Count == 1 &&
            form[AdminMcpConfirmationPage.DecisionField] == AdminMcpConfirmationPage.ApproveDecision;
    }

    private static IResult Page(string html, int status = StatusCodes.Status200OK) =>
        HttpResults.Content(html, "text/html; charset=utf-8", statusCode: status);

    public sealed class ConfirmationForm;
}
