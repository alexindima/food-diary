using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class DietologistInvitationCurrentUserFlowTests(ApiWebApplicationFactory factory)
    : IClassFixture<ApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };

    [RequiresDockerFact]
    public async Task RelationshipWrites_RejectStaleIdentityAndPermissionsWithoutChangingReplacementAsync() {
        AuthenticatedUser owner = await CreateAuthenticatedClientAsync();
        HttpClient client = owner.Client;
        const string relationship = "/api/v1/dietologist/relationship";
        const string permissions = "/api/v1/dietologist/permissions";
        var original = new DietologistPermissionsHttpRequest();
        DietologistPermissionsHttpRequest restricted = original with { ShareGoals = false };

        async Task<Guid> InviteAsync() {
            using HttpResponseMessage invite = await client.PostAsJsonAsync("/api/v1/dietologist/invite",
                new InviteDietologistHttpRequest($"expert-{Guid.NewGuid():N}@example.com", original));
            await AssertStatusCodeAsync(HttpStatusCode.NoContent, invite);
            return (await GetRelationshipAsync(client)).InvitationId;
        }

        Guid first = await InviteAsync();
        using HttpResponseMessage remove = await client.DeleteAsync($"{relationship}?expectedInvitationId={first}");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, remove);
        Guid second = await InviteAsync();
        Assert.NotEqual(first, second);
        var body = new { Permissions = restricted, ExpectedPermissions = original };
        using HttpResponseMessage staleEdit = await client.PutAsJsonAsync($"{permissions}?expectedInvitationId={first}", body);
        using HttpResponseMessage staleDelete = await client.DeleteAsync($"{relationship}?expectedInvitationId={first}");
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, staleEdit);
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, staleDelete);
        using HttpResponseMessage unconditional = await client.DeleteAsync(relationship);
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, unconditional);
        using HttpResponseMessage missing = await client.PutAsJsonAsync(permissions, body);
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, missing);
        string current = $"{permissions}?expectedInvitationId={second}";
        using HttpResponseMessage missingSnapshot = await client.PutAsJsonAsync(current, new { Permissions = restricted });
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, missingSnapshot);
        using HttpResponseMessage change = await client.PutAsJsonAsync(current, body);
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, change);
        using HttpResponseMessage staleSettings = await client.PutAsJsonAsync(current,
            new { Permissions = original, ExpectedPermissions = original });
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, staleSettings);
        DietologistRelationshipPayload final = await GetRelationshipAsync(client);
        Assert.Equal(second, final.InvitationId);
        Assert.False(((JsonElement)final.Permissions).GetProperty("shareGoals").GetBoolean());
    }

    [RequiresDockerFact]
    public async Task DisconnectClient_RequiresTheInvitationDisplayedBeforeConfirmationAsync() {
        AuthenticatedUser owner = await CreateAuthenticatedClientAsync();
        AuthenticatedUser expert = await CreateAuthenticatedClientAsync("dietologist");
        const string root = "/api/v1/dietologist";

        Guid first = await ConnectAsync(owner, expert);
        JsonElement clients = await expert.Client.GetFromJsonAsync<JsonElement>($"{root}/clients");
        Guid displayed = Assert.Single(clients.EnumerateArray()).GetProperty("invitationId").GetGuid();
        Assert.Equal(first, displayed);
        using HttpResponseMessage remove = await owner.Client.DeleteAsync($"{root}/relationship?expectedInvitationId={first}");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, remove);
        Guid second = await ConnectAsync(owner, expert);
        Assert.NotEqual(first, second);

        string path = $"{root}/clients/{owner.UserId}";
        using HttpResponseMessage missing = await expert.Client.DeleteAsync(path);
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, missing);
        using HttpResponseMessage stale = await expert.Client.DeleteAsync($"{path}?expectedInvitationId={displayed}");
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, stale);
        Assert.Equal(second, (await GetRelationshipAsync(owner.Client)).InvitationId);
        using HttpResponseMessage current = await expert.Client.DeleteAsync($"{path}?expectedInvitationId={second}");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, current);
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState.SetAttentionSignalStateCommand")]
    public async Task AttentionSignal_AuditsOnlyTheCurrentInvitationAsync() {
        AuthenticatedUser owner = await CreateAuthenticatedClientAsync();
        AuthenticatedUser expert = await CreateAuthenticatedClientAsync("dietologist");
        Guid previous = await ConnectAsync(owner, expert);
        using HttpResponseMessage remove = await owner.Client.DeleteAsync($"/api/v1/dietologist/relationship?expectedInvitationId={previous}");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, remove);
        Guid current = await ConnectAsync(owner, expert);
        DateTime? accepted = (await GetRelationshipAsync(owner.Client)).AcceptedAtUtc;
        Assert.NotNull(accepted);
        string Signal(Guid invitation) => string.Create(CultureInfo.InvariantCulture, $"DiaryInactivity:{invitation:N}:{accepted.Value:yyyyMMdd}");
        Task<HttpResponseMessage> AcknowledgeAsync(Guid invitation) => expert.Client.PutAsJsonAsync(
            $"/api/v1/dietologist/clients/attention/{Signal(invitation)}/state",
            new SetAttentionSignalStateHttpRequest(owner.UserId, "Acknowledge", SnoozedUntilUtc: null));

        using HttpResponseMessage stale = await AcknowledgeAsync(previous);
        await AssertStatusCodeAsync(HttpStatusCode.Forbidden, stale);
        using HttpResponseMessage acknowledged = await AcknowledgeAsync(current);
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, acknowledged);

        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        string target = await db.Database.SqlQuery<string>($"""
            SELECT "TargetId" AS "Value" FROM "AuditEntries"
            WHERE "Action" = 'dietologist.attention.acknowledged' AND "TargetType" = 'AttentionSignal'
              AND "ActorUserId" = {expert.UserId} AND "SubjectClientUserId" = {owner.UserId}
            """).SingleAsync();
        Assert.Equal(Signal(current), target);
    }

    [RequiresDockerFact]
    public async Task Invite_ThenAcceptCurrentUser_ThenGetCurrentUserInvitation_ReturnsAcceptedStatus() {
        AuthenticatedUser clientUser = await CreateAuthenticatedClientAsync();
        AuthenticatedUser dietologistUser = await CreateAuthenticatedClientAsync("dietologist");

        HttpResponseMessage inviteResponse = await clientUser.Client.PostAsJsonAsync(
            "/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(
                dietologistUser.Email,
                new DietologistPermissionsHttpRequest(
                    ShareMeals: true,
                    ShareStatistics: true,
                    ShareWeight: true,
                    ShareWaist: false,
                    ShareGoals: true,
                    ShareHydration: true)));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, inviteResponse);

        HttpResponseMessage relationshipResponse = await clientUser.Client.GetAsync("/api/v1/dietologist/relationship");
        await AssertStatusCodeAsync(HttpStatusCode.OK, relationshipResponse);
        DietologistRelationshipPayload? relationship = await relationshipResponse.Content.ReadFromJsonAsync<DietologistRelationshipPayload>(JsonOptions);

        Assert.NotNull(relationship);
        Assert.Equal("Pending", relationship.Status);
        Assert.Equal(dietologistUser.Email, relationship.Email);

        HttpResponseMessage invitationResponse = await dietologistUser.Client.GetAsync($"/api/v1/dietologist/invitations/{relationship.InvitationId}/current-user");
        await AssertStatusCodeAsync(HttpStatusCode.OK, invitationResponse);
        DietologistInvitationForCurrentUserPayload? invitation = await invitationResponse.Content.ReadFromJsonAsync<DietologistInvitationForCurrentUserPayload>(JsonOptions);

        Assert.NotNull(invitation);
        Assert.Equal("Pending", invitation.Status);

        HttpResponseMessage acceptResponse = await dietologistUser.Client.PostAsJsonAsync(
            $"/api/v1/dietologist/invitations/{relationship.InvitationId}/accept-current-user",
            new { });
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, acceptResponse);
        SetDietologistToken(dietologistUser);

        HttpResponseMessage acceptedResponse = await dietologistUser.Client.GetAsync($"/api/v1/dietologist/invitations/{relationship.InvitationId}/current-user");
        await AssertStatusCodeAsync(HttpStatusCode.OK, acceptedResponse);
        DietologistInvitationForCurrentUserPayload? acceptedInvitation = await acceptedResponse.Content.ReadFromJsonAsync<DietologistInvitationForCurrentUserPayload>(JsonOptions);

        Assert.NotNull(acceptedInvitation);
        Assert.Equal("Accepted", acceptedInvitation.Status);
        Assert.Equal(clientUser.Email, acceptedInvitation.ClientEmail);

        HttpResponseMessage updatedRelationshipResponse = await clientUser.Client.GetAsync("/api/v1/dietologist/relationship");
        await AssertStatusCodeAsync(HttpStatusCode.OK, updatedRelationshipResponse);
        DietologistRelationshipPayload? updatedRelationship = await updatedRelationshipResponse.Content.ReadFromJsonAsync<DietologistRelationshipPayload>(JsonOptions);

        Assert.NotNull(updatedRelationship);
        Assert.Equal("Accepted", updatedRelationship.Status);
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitationForCurrentUser.DeclineInvitationForCurrentUserCommand")]
    public async Task Invite_ThenDeclineCurrentUser_ThenGetCurrentUserInvitation_ReturnsDeclinedStatus() {
        AuthenticatedUser clientUser = await CreateAuthenticatedClientAsync();
        AuthenticatedUser dietologistUser = await CreateAuthenticatedClientAsync("dietologist");

        HttpResponseMessage inviteResponse = await clientUser.Client.PostAsJsonAsync(
            "/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(
                dietologistUser.Email,
                new DietologistPermissionsHttpRequest()));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, inviteResponse);

        HttpResponseMessage relationshipResponse = await clientUser.Client.GetAsync("/api/v1/dietologist/relationship");
        await AssertStatusCodeAsync(HttpStatusCode.OK, relationshipResponse);
        DietologistRelationshipPayload? relationship = await relationshipResponse.Content.ReadFromJsonAsync<DietologistRelationshipPayload>(JsonOptions);

        Assert.NotNull(relationship);

        HttpResponseMessage declineResponse = await dietologistUser.Client.PostAsJsonAsync(
            $"/api/v1/dietologist/invitations/{relationship.InvitationId}/decline-current-user",
            new { });
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, declineResponse);

        HttpResponseMessage invitationResponse = await dietologistUser.Client.GetAsync($"/api/v1/dietologist/invitations/{relationship.InvitationId}/current-user");
        await AssertStatusCodeAsync(HttpStatusCode.OK, invitationResponse);
        DietologistInvitationForCurrentUserPayload? invitation = await invitationResponse.Content.ReadFromJsonAsync<DietologistInvitationForCurrentUserPayload>(JsonOptions);

        Assert.NotNull(invitation);
        Assert.Equal("Declined", invitation.Status);
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.RevokeInvitation.RevokeInvitationCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.UpdateDietologistPermissions.UpdateDietologistPermissionsCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.DisconnectDietologist.DisconnectDietologistCommand")]
    public async Task PermissionsAndDisconnect_TakeEffectOnNextDietologistApiRequest(bool bySpecialist) {
        await EnsureDietologistRoleAsync();
        AuthenticatedUser clientUser = await CreateAuthenticatedClientAsync();
        AuthenticatedUser dietologistUser = await CreateAuthenticatedClientAsync("dietologist");
        await RefreshAccessTokenAsync(dietologistUser);

        HttpResponseMessage inviteResponse = await clientUser.Client.PostAsJsonAsync(
            "/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(dietologistUser.Email, new DietologistPermissionsHttpRequest()));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, inviteResponse);
        DietologistRelationshipPayload relationship = await GetRelationshipAsync(clientUser.Client);
        HttpResponseMessage acceptResponse = await dietologistUser.Client.PostAsJsonAsync(
            $"/api/v1/dietologist/invitations/{relationship.InvitationId}/accept-current-user",
            new { });
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, acceptResponse);
        await RefreshAccessTokenAsync(dietologistUser);

        string dashboardUrl = $"/api/v1/dietologist/clients/{clientUser.UserId}/dashboard?dateFrom=2026-07-01&dateTo=2026-07-14&page=1&pageSize=10&trendDays=14&locale=en";
        await AssertStatusCodeAsync(HttpStatusCode.OK, await dietologistUser.Client.GetAsync(dashboardUrl));
        string compareUrl = $"{dashboardUrl}&comparePrevious=true";
        using HttpResponseMessage comparisonResponse = await dietologistUser.Client.GetAsync(compareUrl);
        await AssertStatusCodeAsync(HttpStatusCode.OK, comparisonResponse);
        using var overview = JsonDocument.Parse(await comparisonResponse.Content.ReadAsStringAsync());
        JsonElement comparison = overview.RootElement.GetProperty("comparison");
        Assert.Equal("2026-06-17", comparison.GetProperty("previousFrom").GetString());
        Assert.Equal("2026-06-30", comparison.GetProperty("previousTo").GetString());
        Assert.Equal(14, comparison.GetProperty("days").GetArrayLength());
        Assert.All(comparison.GetProperty("days").EnumerateArray(), day => Assert.False(day.GetProperty("hasMeals").GetBoolean()));

        var noPermissions = new DietologistPermissionsHttpRequest(
            ShareMeals: false,
            ShareStatistics: false,
            ShareWeight: false,
            ShareWaist: false,
            ShareGoals: false,
            ShareHydration: false,
            ShareProfile: false,
            ShareFasting: false);
        HttpResponseMessage updateResponse = await clientUser.Client.PutAsJsonAsync(
            $"/api/v1/dietologist/permissions?expectedInvitationId={relationship.InvitationId}",
            new UpdateDietologistPermissionsHttpRequest(noPermissions, new DietologistPermissionsHttpRequest()));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, updateResponse);
        await RefreshAccessTokenAsync(dietologistUser);

        HttpResponseMessage revokedPermissionResponse = await dietologistUser.Client.GetAsync(dashboardUrl);
        Assert.Equal(HttpStatusCode.Forbidden, revokedPermissionResponse.StatusCode);
        using HttpResponseMessage revokedComparison = await dietologistUser.Client.GetAsync(compareUrl);
        Assert.Equal(HttpStatusCode.Forbidden, revokedComparison.StatusCode);

        HttpResponseMessage restoreResponse = await clientUser.Client.PutAsJsonAsync(
            $"/api/v1/dietologist/permissions?expectedInvitationId={relationship.InvitationId}",
            new UpdateDietologistPermissionsHttpRequest(new DietologistPermissionsHttpRequest(), noPermissions));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, restoreResponse);
        await RefreshAccessTokenAsync(dietologistUser);
        await AssertStatusCodeAsync(HttpStatusCode.OK, await dietologistUser.Client.GetAsync(dashboardUrl));

        Assert.Equal("Accepted", (await GetRelationshipAsync(clientUser.Client)).Status);
        using HttpResponseMessage disconnectResponse = bySpecialist
            ? await dietologistUser.Client.DeleteAsync($"/api/v1/dietologist/clients/{clientUser.UserId}?expectedInvitationId={relationship.InvitationId}")
            : await clientUser.Client.DeleteAsync($"/api/v1/dietologist/relationship?expectedInvitationId={relationship.InvitationId}");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, disconnectResponse);
        using HttpResponseMessage after = await clientUser.Client.GetAsync("/api/v1/dietologist/relationship");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, after);
        await RefreshAccessTokenAsync(dietologistUser);
        using HttpResponseMessage stale = await dietologistUser.Client.PostAsJsonAsync(
            $"/api/v1/dietologist/invitations/{relationship.InvitationId}/accept-current-user", new { });
        await AssertStatusCodeAsync(HttpStatusCode.NotFound, stale);
        HttpResponseMessage disconnectedResponse = await dietologistUser.Client.GetAsync(dashboardUrl);
        Assert.Equal(HttpStatusCode.Forbidden, disconnectedResponse.StatusCode);
    }

    [RequiresDockerFact]
    public async Task GoalsAccess_ExposesOnlyGoalsAndRechecksPermissionsAsync() {
        await EnsureDietologistRoleAsync();
        AuthenticatedUser clientUser = await CreateAuthenticatedClientAsync();
        AuthenticatedUser dietologistUser = await CreateAuthenticatedClientAsync("dietologist");
        AuthenticatedUser unrelatedUser = await CreateAuthenticatedClientAsync("unrelated-dietologist");
        SetDietologistToken(unrelatedUser);

        HttpResponseMessage goalsUpdate = await clientUser.Client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(clientUser.Client, "/api/v1/goals"), new {
            dailyCalorieTarget = 2100,
            proteinTarget = 125,
            fatTarget = 60,
            carbTarget = 240,
            fiberTarget = 0,
            waterGoal = 1800,
            desiredWeightKg = 65.5,
            desiredWaistCm = 78,
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, goalsUpdate);
        HttpResponseMessage profileUpdate = await clientUser.Client.PatchAsJsonAsync("/api/v1/users/info", new {
            firstName = "Private",
            lastName = "Profile",
            birthDate = "1991-02-03",
            heightCm = 181,
            stepGoal = 6000,
            hydrationGoal = 2600,
            expectedGoalsRevision = (await goalsUpdate.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("revision").GetString(),
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, profileUpdate);

        var permissions = new DietologistPermissionsHttpRequest(
            ShareMeals: false, ShareStatistics: false, ShareWeight: false, ShareWaist: false,
            ShareGoals: true, ShareHydration: false, ShareProfile: true, ShareFasting: false);
        HttpResponseMessage invite = await clientUser.Client.PostAsJsonAsync("/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(dietologistUser.Email, permissions));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, invite);
        DietologistRelationshipPayload relationship = await GetRelationshipAsync(clientUser.Client);
        SetDietologistToken(dietologistUser);
        HttpResponseMessage pendingRead = await dietologistUser.Client.GetAsync($"/api/v1/dietologist/clients/{clientUser.UserId}/goals");
        Assert.Equal(HttpStatusCode.Forbidden, pendingRead.StatusCode);
        HttpResponseMessage accept = await dietologistUser.Client.PostAsJsonAsync(
            $"/api/v1/dietologist/invitations/{relationship.InvitationId}/accept-current-user", new { });
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, accept);
        SetDietologistToken(dietologistUser);

        await AssertGoalsOnlyPayloadAsync(dietologistUser.Client, clientUser.UserId);
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, await clientUser.Client.PutAsJsonAsync("/api/v1/users/privacy", new {
            Purpose = PrivacyConsentPurpose.HealthTracking,
            Granted = false,
            NoticeVersion = PrivacyNoticeVersions.Current,
        }));
        await AssertStatusCodeAsync(HttpStatusCode.Forbidden,
            await dietologistUser.Client.GetAsync($"/api/v1/dietologist/clients/{clientUser.UserId}/goals"));
        Assert.Empty((await dietologistUser.Client.GetFromJsonAsync<JsonElement[]>("/api/v1/dietologist/clients"))!);
        await clientUser.Client.GrantHealthTrackingConsentAsync();
        await AssertGoalsOnlyPayloadAsync(dietologistUser.Client, clientUser.UserId);
        HttpResponseMessage unrelatedRead = await unrelatedUser.Client.GetAsync($"/api/v1/dietologist/clients/{clientUser.UserId}/goals");
        Assert.Equal(HttpStatusCode.Forbidden, unrelatedRead.StatusCode);

        HttpResponseMessage revokeProfile = await clientUser.Client.PutAsJsonAsync($"/api/v1/dietologist/permissions?expectedInvitationId={relationship.InvitationId}",
            new UpdateDietologistPermissionsHttpRequest(permissions with { ShareProfile = false }, permissions));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, revokeProfile);
        HttpResponseMessage newPrivateProfile = await clientUser.Client.PatchAsJsonAsync("/api/v1/users/info", new {
            firstName = "New private name",
            birthDate = "2001-01-01",
            heightCm = 182,
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, newPrivateProfile);
        await AssertGoalsOnlyPayloadAsync(dietologistUser.Client, clientUser.UserId);

        DietologistPermissionsHttpRequest currentPermissions = permissions with { ShareProfile = false };
        foreach (bool shareProfile in new[] { false, true }) {
            DietologistPermissionsHttpRequest nextPermissions = permissions with { ShareGoals = false, ShareProfile = shareProfile };
            HttpResponseMessage revokeGoals = await clientUser.Client.PutAsJsonAsync($"/api/v1/dietologist/permissions?expectedInvitationId={relationship.InvitationId}",
                new UpdateDietologistPermissionsHttpRequest(nextPermissions, currentPermissions));
            currentPermissions = nextPermissions;
            await AssertStatusCodeAsync(HttpStatusCode.NoContent, revokeGoals);
            HttpResponseMessage denied = await dietologistUser.Client.GetAsync($"/api/v1/dietologist/clients/{clientUser.UserId}/goals");
            Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        }
        HttpResponseMessage restoreGoals = await clientUser.Client.PutAsJsonAsync($"/api/v1/dietologist/permissions?expectedInvitationId={relationship.InvitationId}",
            new UpdateDietologistPermissionsHttpRequest(permissions with { ShareProfile = false }, currentPermissions));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, restoreGoals);
        await AssertGoalsOnlyPayloadAsync(dietologistUser.Client, clientUser.UserId);
        HttpResponseMessage disconnect = await clientUser.Client.DeleteAsync($"/api/v1/dietologist/relationship?expectedInvitationId={relationship.InvitationId}");
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, disconnect);
        HttpResponseMessage disconnectedRead = await dietologistUser.Client.GetAsync($"/api/v1/dietologist/clients/{clientUser.UserId}/goals");
        Assert.Equal(HttpStatusCode.Forbidden, disconnectedRead.StatusCode);
    }

    [RequiresDockerFact]
    public async Task UnconfirmedRecipient_CannotReadAcceptOrDeclineCurrentUserInvitationAsync() {
        AuthenticatedUser clientUser = await CreateAuthenticatedClientAsync();
        AuthenticatedUser recipient = await CreateAuthenticatedClientAsync("unconfirmed-recipient", confirmEmail: false);
        HttpResponseMessage invite = await clientUser.Client.PostAsJsonAsync(
            "/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(recipient.Email, new DietologistPermissionsHttpRequest()));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, invite);
        DietologistRelationshipPayload relationship = await GetRelationshipAsync(clientUser.Client);
        string invitationUrl = $"/api/v1/dietologist/invitations/{relationship.InvitationId}";

        HttpResponseMessage read = await recipient.Client.GetAsync($"{invitationUrl}/current-user");
        await AssertStatusCodeAsync(HttpStatusCode.Forbidden, read);
        HttpResponseMessage accept = await recipient.Client.PostAsJsonAsync($"{invitationUrl}/accept-current-user", new { });
        await AssertStatusCodeAsync(HttpStatusCode.Forbidden, accept);
        HttpResponseMessage decline = await recipient.Client.PostAsJsonAsync($"{invitationUrl}/decline-current-user", new { });
        await AssertStatusCodeAsync(HttpStatusCode.Forbidden, decline);

        Assert.Equal("Pending", (await GetRelationshipAsync(clientUser.Client)).Status);
    }

    private static async Task AssertGoalsOnlyPayloadAsync(HttpClient client, Guid clientUserId) {
        HttpResponseMessage response = await client.GetAsync($"/api/v1/dietologist/clients/{clientUserId}/goals");
        await AssertStatusCodeAsync(HttpStatusCode.OK, response);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement goals = body.RootElement;
        string[] allowedProperties = [
            "id", "dailyCalorieTarget", "proteinTarget", "fatTarget", "carbTarget", "fiberTarget",
            "waterGoal", "hydrationGoal", "desiredWeightKg", "desiredWaistCm", "stepGoal",
        ];
        Assert.Equal(allowedProperties.Order(StringComparer.Ordinal),
            goals.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
        Assert.Equal(clientUserId, goals.GetProperty("id").GetGuid());
        Assert.Equal(2100, goals.GetProperty("dailyCalorieTarget").GetDouble());
        Assert.Equal(125, goals.GetProperty("proteinTarget").GetDouble());
        Assert.Equal(60, goals.GetProperty("fatTarget").GetDouble());
        Assert.Equal(240, goals.GetProperty("carbTarget").GetDouble());
        Assert.Equal(0, goals.GetProperty("fiberTarget").GetDouble());
        Assert.Equal(2600, goals.GetProperty("waterGoal").GetDouble());
        Assert.Equal(2600, goals.GetProperty("hydrationGoal").GetDouble());
        Assert.Equal(65.5, goals.GetProperty("desiredWeightKg").GetDouble());
        Assert.Equal(78, goals.GetProperty("desiredWaistCm").GetDouble());
        Assert.Equal(6000, goals.GetProperty("stepGoal").GetInt32());
    }

    private async Task<AuthenticatedUser> CreateAuthenticatedClientAsync(string emailPrefix = "api-tests", bool confirmEmail = true) {
        HttpClient client = factory.CreateClient();
        string email = $"{emailPrefix}-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en")).ConfigureAwait(false);
        registerResponse.EnsureSuccessStatusCode();

        AuthPayload? authPayload = await registerResponse.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(authPayload);
        AuthenticationResponseCookies.ApplyBrowserSession(client, AuthenticationResponseCookies.ReadBrowserSession(registerResponse));
        await client.GrantHealthTrackingConsentAsync();

        Assert.NotNull(authPayload.User);
        var registeredUser = new AuthenticatedUser(client, email, authPayload.User.Id);
        if (confirmEmail) {
            string token = factory.EmailSender.GetRequiredEmailVerificationToken(email);
            HttpResponseMessage verification = await client.PostAsJsonAsync(
                "/api/v1/auth/verify-email",
                new { registeredUser.UserId, Token = token }).ConfigureAwait(false);
            await AssertStatusCodeAsync(HttpStatusCode.NoContent, verification).ConfigureAwait(false);
            await RefreshAccessTokenAsync(registeredUser).ConfigureAwait(false);
        }

        return registeredUser;
    }

    private async Task<Guid> ConnectAsync(AuthenticatedUser owner, AuthenticatedUser expert) {
        using HttpResponseMessage invite = await owner.Client.PostAsJsonAsync("/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(expert.Email, new DietologistPermissionsHttpRequest()));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, invite);
        Guid invitationId = (await GetRelationshipAsync(owner.Client)).InvitationId;
        using HttpResponseMessage accept = await expert.Client.PostAsJsonAsync(
            $"/api/v1/dietologist/invitations/{invitationId}/accept-current-user", new { });
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, accept);
        SetDietologistToken(expert);
        return invitationId;
    }

    private async Task EnsureDietologistRoleAsync() {
        AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using (scope.ConfigureAwait(false)) {
            FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            if (!dbContext.Roles.Any(role => role.Name == RoleNames.Dietologist)) {
                dbContext.Roles.Add(Role.Create(RoleNames.Dietologist));
                await dbContext.SaveChangesAsync().ConfigureAwait(false);
            }
        }
    }

    private void SetDietologistToken(AuthenticatedUser user) {
        using IServiceScope scope = factory.Services.CreateScope();
        IJwtTokenGenerator tokenGenerator = scope.ServiceProvider.GetRequiredService<IJwtTokenGenerator>();
        FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        long securityVersion = dbContext.Users
            .Where(candidate => candidate.Id == new UserId(user.UserId))
            .Select(candidate => candidate.SecurityVersion)
            .Single();
        string token = tokenGenerator.GenerateAccessToken(
            new UserId(user.UserId),
            user.Email,
            [RoleNames.Dietologist],
            expiresAtUtc: null,
            securityVersion,
            new RefreshTokenSessionId(Guid.Parse(user.Client.DefaultRequestHeaders.GetValues("Cookie").Single().Split('=')[1][..32])));
        user.Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
    }

    private static async Task RefreshAccessTokenAsync(AuthenticatedUser user) {
        HttpResponseMessage response = await user.Client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new LoginHttpRequest(user.Email, "Password123!")).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        AuthPayload? authPayload = await response.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(authPayload);
        AuthenticationResponseCookies.ApplyBrowserSession(user.Client, AuthenticationResponseCookies.ReadBrowserSession(response));
    }

    private async Task<DietologistRelationshipPayload> GetRelationshipAsync(HttpClient client) {
        HttpResponseMessage response = await client.GetAsync("/api/v1/dietologist/relationship").ConfigureAwait(false);
        await AssertStatusCodeAsync(HttpStatusCode.OK, response).ConfigureAwait(false);
        DietologistRelationshipPayload? relationship = await response.Content
            .ReadFromJsonAsync<DietologistRelationshipPayload>(JsonOptions)
            .ConfigureAwait(false);
        Assert.NotNull(relationship);
        return relationship;
    }

    private static async Task AssertStatusCodeAsync(HttpStatusCode expected, HttpResponseMessage response) {
        if (response.StatusCode == expected) {
            return;
        }

        string body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        Assert.Fail(string.Create(CultureInfo.InvariantCulture, $"Expected {(int)expected} ({expected}), got {(int)response.StatusCode} ({response.StatusCode}). Body: {body}"));
    }

    [ExcludeFromCodeCoverage]
    private sealed record AuthPayload(string SessionId, UserPayload User);

    [ExcludeFromCodeCoverage]
    private sealed record UserPayload(Guid Id);

    [ExcludeFromCodeCoverage]
    private sealed record AuthenticatedUser(HttpClient Client, string Email, Guid UserId);

    [ExcludeFromCodeCoverage]
    private sealed record DietologistRelationshipPayload(
        Guid InvitationId,
        string Status,
        string Email,
        string? FirstName,
        string? LastName,
        Guid? DietologistUserId,
        object Permissions,
        DateTime CreatedAtUtc,
        DateTime ExpiresAtUtc,
        DateTime? AcceptedAtUtc);

    [ExcludeFromCodeCoverage]
    private sealed record DietologistInvitationForCurrentUserPayload(
        Guid InvitationId,
        Guid ClientUserId,
        string ClientEmail,
        string? ClientFirstName,
        string? ClientLastName,
        string Status,
        DateTime CreatedAtUtc,
        DateTime ExpiresAtUtc);
}
