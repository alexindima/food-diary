using System.Net;
using System.Security.Claims;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Presentation.Extensions;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Results;
using FoodDiary.Web.Api.Extensions;
using FoodDiary.Web.Api.Options;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using CorsOptionsFactory = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpConfirmationTransportTests {
    private static readonly Uri AdminOrigin = new("https://admin.fooddiary.example");
    private const string TokenField = "__RequestVerificationToken";

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ReviewRequiresAdminAndMutationRequiresTheBrowserForm(bool concurrentChange) {
        var actorId = Guid.NewGuid();
        var operationId = Guid.NewGuid();
        var get = new GetAdminMcpOperationQuery(actorId, operationId);
        var confirm = new ConfirmAdminMcpOperationCommand(actorId, operationId);
        var operation = new AdminMcpOperationModel(operationId, AdminMcpOperationKind.ExtendManualPremium,
            AdminMcpOperationStatus.Pending, new AdminMcpUserModel(Guid.NewGuid(), "member@example.test", IsActive: true, ManualPremiumEndsAtUtc: null),
            "<script>review</script>", DateTimeOffset.UtcNow.AddDays(7), DateTimeOffset.UtcNow.AddMinutes(15), AppliedAtUtc: null) {
            AssignedPremiumAlreadyCoversRequestedEnd = true,
        };
        ISender sender = Substitute.For<ISender>();
        sender.Send(get, Arg.Any<CancellationToken>()).Returns(Result.Success(operation));
        sender.Send(confirm, Arg.Any<CancellationToken>()).Returns(_ => concurrentChange
            ? Task.FromException<Result<AdminMcpOperationModel>>(new DbUpdateConcurrencyException())
            : Task.FromResult(Result.Success(operation with { Status = AdminMcpOperationStatus.Applied })));
        await using WebApplication app = CreateApp(sender, actorId, operation.Target.UserId);
        await app.StartAsync(CancellationToken.None);
        using HttpClient client = app.GetTestClient();
        client.BaseAddress = AdminOrigin;
        string path = $"/api/admin/mcp/operations/{operationId:D}";

        client.DefaultRequestHeaders.Add("X-Test-Authentication", "Bearer");
        using HttpResponseMessage denied = await client.GetAsync(path, CancellationToken.None);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        client.DefaultRequestHeaders.Remove("X-Test-Authentication");
        client.DefaultRequestHeaders.Add("X-Test-Authentication", BrowserSessionCookieService.Scheme);
        using HttpResponseMessage wrongHost = await client.GetAsync(new Uri($"https://fooddiary.example{path}"), CancellationToken.None);
        Assert.Equal(HttpStatusCode.NotFound, wrongHost.StatusCode);
        client.DefaultRequestHeaders.Add("X-Test-Other-Admin", "1");
        using HttpResponseMessage otherAdmin = await client.GetAsync(path, CancellationToken.None);
        Assert.Equal(HttpStatusCode.Forbidden, otherAdmin.StatusCode);
        client.DefaultRequestHeaders.Remove("X-Test-Other-Admin");
        client.DefaultRequestHeaders.AcceptLanguage.ParseAdd("ru");
        using HttpResponseMessage preview = await client.GetAsync(path, CancellationToken.None);
        string html = await preview.Content.ReadAsStringAsync(CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.OK, preview.StatusCode),
            () => Assert.True(preview.Headers.CacheControl?.NoStore),
            () => Assert.Contains("Продление ручного Premium", html, StringComparison.Ordinal),
            () => Assert.Contains("У пользователя уже есть Premium как минимум до указанной даты.", html, StringComparison.Ordinal),
            () => Assert.Contains("member@example.test", html, StringComparison.Ordinal),
            () => Assert.Contains("&lt;script&gt;review&lt;/script&gt;", html, StringComparison.Ordinal));
        await sender.DidNotReceive().Send(confirm, Arg.Any<CancellationToken>());
        string cookie = Assert.Single(preview.Headers.GetValues("Set-Cookie")).Split(';', 2)[0];
        string token = ReadFormToken(html);

        using HttpResponseMessage crossOrigin = await PostAsync(client, path, cookie, "https://fooddiary.example", token);
        using HttpResponseMessage noToken = await PostAsync(client, path, cookie, AdminOrigin.GetLeftPart(UriPartial.Authority), string.Empty);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Forbidden, crossOrigin.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, noToken.StatusCode));
        await sender.DidNotReceive().Send(confirm, Arg.Any<CancellationToken>());

        using HttpResponseMessage approved = await PostAsync(client, path, cookie, AdminOrigin.GetLeftPart(UriPartial.Authority), token);
        await sender.Received(1).Send(confirm, Arg.Any<CancellationToken>());
        if (!concurrentChange) {
            Assert.Multiple(
                () => Assert.Equal(HttpStatusCode.SeeOther, approved.StatusCode),
                () => Assert.Equal(path, approved.Headers.Location?.OriginalString));
            return;
        }

        string conflict = await approved.Content.ReadAsStringAsync(CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Conflict, approved.StatusCode),
            () => Assert.Equal("text/html", approved.Content.Headers.ContentType?.MediaType),
            () => Assert.True(approved.Headers.CacheControl?.NoStore),
            () => Assert.Contains("Данные изменились во время подтверждения.", conflict, StringComparison.Ordinal),
            () => Assert.Contains($"href=\"{path}\"", conflict, StringComparison.Ordinal));

        sender.Send(get, Arg.Any<CancellationToken>()).Returns(Result.Success(operation with { Status = AdminMcpOperationStatus.Stale }));
        using HttpResponseMessage refreshed = await client.GetAsync(path, CancellationToken.None);
        string refreshedHtml = await refreshed.Content.ReadAsStringAsync(CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode),
            () => Assert.Contains("Данные изменились. Подготовь операцию заново в Codex.", refreshedHtml, StringComparison.Ordinal),
            () => Assert.DoesNotContain("<form", refreshedHtml, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ReviewAndConfirmationReportMissingDraftsWithoutOfferingAnotherSubmission(bool qaAccount) {
        var actorId = Guid.NewGuid();
        var operationId = Guid.NewGuid();
        var missingId = Guid.NewGuid();
        var get = new GetAdminMcpOperationQuery(actorId, operationId);
        var confirm = new ConfirmAdminMcpOperationCommand(actorId, operationId);
        var getQa = new GetAdminMcpQaAccountQuery(actorId, operationId);
        var confirmQa = new ConfirmAdminMcpQaAccountCommand(actorId, operationId);
        Error unavailable = AdminMcpOperationErrors.NotFound;
        DateTimeOffset now = DateTimeOffset.UtcNow;
        var draft = new AdminMcpOperationModel(operationId, AdminMcpOperationKind.DeactivateAccount,
            AdminMcpOperationStatus.Pending, new AdminMcpUserModel(Guid.NewGuid(), Email: null, IsActive: true, ManualPremiumEndsAtUtc: null),
            "Fixture review", PremiumEndsAtUtc: null, now.AddMinutes(15), AppliedAtUtc: null);
        var qaDraft = new AdminMcpQaAccountModel(operationId, AdminMcpOperationStatus.Pending, "qa@example.test",
            UserId: null, now.AddMinutes(15), AppliedAtUtc: null);
        ISender sender = Substitute.For<ISender>();
        sender.Send(get, Arg.Any<CancellationToken>()).Returns(Result.Success(draft));
        sender.Send(getQa, Arg.Any<CancellationToken>()).Returns(Result.Success(qaDraft));
        sender.Send(new GetAdminMcpOperationQuery(actorId, missingId), Arg.Any<CancellationToken>()).Returns(Result.Failure<AdminMcpOperationModel>(unavailable));
        sender.Send(new GetAdminMcpQaAccountQuery(actorId, missingId), Arg.Any<CancellationToken>()).Returns(Result.Failure<AdminMcpQaAccountModel>(unavailable));
        sender.Send(confirm, Arg.Any<CancellationToken>()).Returns(Result.Failure<AdminMcpOperationModel>(unavailable));
        sender.Send(confirmQa, Arg.Any<CancellationToken>()).Returns(Result.Failure<AdminMcpQaAccountModel>(unavailable));
        await using WebApplication app = CreateApp(sender, actorId, Guid.NewGuid());
        await app.StartAsync(CancellationToken.None);
        using HttpClient client = app.GetTestClient();
        client.BaseAddress = AdminOrigin;
        client.DefaultRequestHeaders.Add("X-Test-Authentication", BrowserSessionCookieService.Scheme);
        string prefix = qaAccount ? "/api/admin/mcp/qa-accounts/" : "/api/admin/mcp/operations/";
        string path = $"{prefix}{operationId:D}";
        string origin = AdminOrigin.GetLeftPart(UriPartial.Authority);

        using HttpResponseMessage missing = await client.GetAsync($"{prefix}{missingId:D}", CancellationToken.None);
        await AssertUnavailableAsync(missing);
        using HttpResponseMessage preview = await client.GetAsync(path, CancellationToken.None);
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        string html = await preview.Content.ReadAsStringAsync(CancellationToken.None);
        if (!qaAccount) {
            Assert.Contains("No email address", html, StringComparison.Ordinal);
            Assert.Contains("Deactivating the account ends its active FoodDiary sessions.", html, StringComparison.Ordinal);
        }
        string cookie = Assert.Single(preview.Headers.GetValues("Set-Cookie")).Split(';', 2)[0];
        string token = ReadFormToken(html);
        using var jsonRequest = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(new { decision = "approve" }) };
        jsonRequest.Headers.Add("Origin", origin);
        using HttpResponseMessage json = await client.SendAsync(jsonRequest, CancellationToken.None);
        using HttpResponseMessage declined = await PostAsync(client, path, cookie, origin, token, decision: "deny");
        Assert.Equal(HttpStatusCode.BadRequest, json.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, declined.StatusCode);
        await sender.DidNotReceive().Send(confirm, Arg.Any<CancellationToken>());
        await sender.DidNotReceive().Send(confirmQa, Arg.Any<CancellationToken>());

        using HttpResponseMessage removed = await PostAsync(client, path, cookie, origin, token);
        await AssertUnavailableAsync(removed);
        await sender.Received(qaAccount ? 0 : 1).Send(confirm, Arg.Any<CancellationToken>());
        await sender.Received(qaAccount ? 1 : 0).Send(confirmQa, Arg.Any<CancellationToken>());

    }

    [Theory]
    [InlineData(AdminMcpOperationStatus.Expired, "Confirmation expired")]
    [InlineData(AdminMcpOperationStatus.Applied, "Action applied.")]
    [InlineData(AdminMcpOperationStatus.Stale, "The account changed.")]
    public async Task ClosedDeactivationReviewShowsItsStatusWithoutAnApprovalForm(AdminMcpOperationStatus status, string expectedMessage) {
        var actorId = Guid.NewGuid();
        var operationId = Guid.NewGuid();
        var target = new AdminMcpUserModel(Guid.NewGuid(), "member@example.test", IsActive: status != AdminMcpOperationStatus.Stale,
            ManualPremiumEndsAtUtc: null);
        DateTimeOffset now = DateTimeOffset.UtcNow;
        DateTimeOffset expires = status == AdminMcpOperationStatus.Expired ? now.AddMinutes(-1) : now.AddMinutes(5);
        var operation = new AdminMcpOperationModel(operationId, AdminMcpOperationKind.DeactivateAccount, status, target,
            "Fixture review", PremiumEndsAtUtc: null, expires, status == AdminMcpOperationStatus.Applied ? now.AddMinutes(-2) : null);
        ISender sender = Substitute.For<ISender>();
        sender.Send(new GetAdminMcpOperationQuery(actorId, operationId), Arg.Any<CancellationToken>()).Returns(Result.Success(operation));
        await using WebApplication app = CreateApp(sender, actorId, target.UserId);
        await app.StartAsync(CancellationToken.None);
        using HttpClient client = app.GetTestClient();
        client.BaseAddress = AdminOrigin;
        client.DefaultRequestHeaders.Add("X-Test-Authentication", BrowserSessionCookieService.Scheme);

        using HttpResponseMessage review = await client.GetAsync($"/api/admin/mcp/operations/{operationId:D}", CancellationToken.None);

        string html = await review.Content.ReadAsStringAsync(CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.OK, review.StatusCode),
            () => Assert.Contains(expectedMessage, html, StringComparison.Ordinal),
            () => Assert.DoesNotContain("<form", html, StringComparison.Ordinal),
            () => Assert.Equal(status == AdminMcpOperationStatus.Applied, html.Contains("Applied at", StringComparison.Ordinal)));
        if (status == AdminMcpOperationStatus.Stale) {
            Assert.Contains("Inactive", html, StringComparison.Ordinal);
        }
    }

    private static WebApplication CreateApp(ISender sender, Guid actorId, Guid otherAdminId) {
        WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Production" });
        builder.Configuration["AllowedHosts"] = "*";
        builder.WebHost.UseTestServer();
        builder.Services.AddSingleton(sender);
        builder.Services.AddAntiforgery();
        builder.Services.AddAuthorization();
        builder.Services.AddProblemDetails();
        builder.Services.AddExceptionHandler<ApiExceptionHandler>();
        builder.Services.AddSingleton(CorsOptionsFactory.Create(new ApiCorsOptions { Origins = ["https://fooddiary.example"] }));
        WebApplication app = builder.Build();
        app.UseExceptionHandler();
        app.UseRequestLocalization(options => options.SetDefaultCulture("en").AddSupportedCultures("ru", "en").AddSupportedUICultures("ru", "en"));
        app.Use((context, next) => {
            string scheme = context.Request.Headers["X-Test-Authentication"].ToString();
            if (scheme.Length > 0) {
                Guid authenticatedActor = context.Request.Headers["X-Test-Other-Admin"] == "1" ? otherAdminId : actorId;
                context.User = new ClaimsPrincipal(new ClaimsIdentity([
                    new Claim(ClaimTypes.NameIdentifier, authenticatedActor.ToString("D")),
                    new Claim(ClaimTypes.Role, PresentationRoleNames.Admin),
                ], scheme));
            }
            return next(context);
        });
        app.UseMiddleware<BrowserRequestProtectionMiddleware>();
        app.MapAdminMcpConfirmation(AdminOrigin, BrowserSessionCookieService.Scheme, actorId);
        return app;
    }

    private static async Task AssertUnavailableAsync(HttpResponseMessage response) {
        string html = await response.Content.ReadAsStringAsync(CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.NotFound, response.StatusCode),
            () => Assert.True(response.Headers.CacheControl?.NoStore),
            () => Assert.Contains("Action unavailable", html, StringComparison.Ordinal),
            () => Assert.DoesNotContain("<form", html, StringComparison.Ordinal));
    }

    private static string ReadFormToken(string html) {
        string marker = $"name=\"{TokenField}\" value=\"";
        int index = html.IndexOf(marker, StringComparison.Ordinal);
        Assert.True(index >= 0, "The pending confirmation must include an antiforgery token.");
        string tail = html[(index + marker.Length)..];
        return tail[..tail.IndexOf('"', StringComparison.Ordinal)];
    }

    private static async Task<HttpResponseMessage> PostAsync(HttpClient client, string path, string cookie, string origin, string token, string decision = "approve") {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) {
            Content = new FormUrlEncodedContent([new(TokenField, token), new("decision", decision)]),
        };
        request.Headers.Add("Cookie", cookie);
        request.Headers.Add("Origin", origin);
        return await client.SendAsync(request, CancellationToken.None);
    }
}
