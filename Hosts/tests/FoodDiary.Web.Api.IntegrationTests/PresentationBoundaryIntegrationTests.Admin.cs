using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Users.Presentation.Requests;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class PresentationBoundaryIntegrationTests {
    [RequiresDockerFact]
    public async Task AdminDashboard_WithAuthenticatedNonAdminUser_ReturnsForbidden() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());

        HttpResponseMessage response = await client.GetAsync("/api/v1/admin/dashboard");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.NotNull(payload);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode),
            () => Assert.Equal("Authentication.Forbidden", payload.Error),
            () => Assert.Equal("You do not have permission to access this resource.", payload.Message),
            () => Assert.False(string.IsNullOrWhiteSpace(payload.TraceId)));
    }

    [RequiresDockerFact]
    public async Task AdminDashboard_WithAdminRole_ReturnsOk() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);

        HttpResponseMessage response = await client.GetAsync("/api/v1/admin/dashboard");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task AdminAchievementDefinitions_EnforcesAuthenticationAndAdminRole() {
        HttpClient anonymousClient = testAuthFactory.CreateClient();
        HttpResponseMessage anonymous = await anonymousClient.GetAsync("/api/v1/admin/achievement-definitions");
        ErrorPayload? anonymousPayload = await anonymous.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        HttpClient userClient = testAuthFactory.CreateClient();
        userClient.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        userClient.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        HttpResponseMessage forbidden = await userClient.GetAsync("/api/v1/admin/achievement-definitions");
        ErrorPayload? forbiddenPayload = await forbidden.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.NotNull(anonymousPayload);
        Assert.NotNull(forbiddenPayload);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode),
            () => Assert.Equal("Authentication.Unauthorized", anonymousPayload.Error),
            () => Assert.Equal("Authentication is required.", anonymousPayload.Message),
            () => Assert.False(string.IsNullOrWhiteSpace(anonymousPayload.TraceId)),
            () => Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode),
            () => Assert.Equal("Authentication.Forbidden", forbiddenPayload.Error),
            () => Assert.False(string.IsNullOrWhiteSpace(forbiddenPayload.TraceId)));
    }

    [RequiresDockerFact]
    public async Task AdminAchievementDefinitions_WithNullKey_ReturnsValidationContract() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/admin/achievement-definitions",
            new {
                key = (string?)null,
                category = "habits",
                metric = "TotalMeals",
                threshold = 10,
                titleRu = "Название",
                titleEn = "Title",
                descriptionRu = "Описание",
                descriptionEn = "Description",
                icon = "trophy",
                sortOrder = 10,
                isActive = true,
            });
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode),
            () => Assert.NotNull(payload),
            () => Assert.Equal("Validation.Invalid", payload?.Error));
    }

    [RequiresDockerFact]
    public async Task AdminUserSetPassword_WithAdminRole_ReplacesUserPassword() {
        HttpClient client = testAuthFactory.CreateClient();
        string email = $"admin-password-{Guid.NewGuid():N}@example.com";
        const string oldPassword = "Password123!";
        const string newPassword = "NewPassword456!";

        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, oldPassword, "en"));
        registerResponse.EnsureSuccessStatusCode();

        using var registerJson = JsonDocument.Parse(await registerResponse.Content.ReadAsStringAsync());
        Guid userId = registerJson.RootElement["user"]["id"].GetGuid();

        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);

        HttpResponseMessage setPasswordResponse = await client.PatchAsJsonAsync(
            $"/api/v1/admin/users/{userId}/password",
            new AdminUserSetPasswordHttpRequest(newPassword));

        Assert.Equal(HttpStatusCode.NoContent, setPasswordResponse.StatusCode);

        client.DefaultRequestHeaders.Remove(TestAuthenticationHandler.AuthenticateHeader);
        client.DefaultRequestHeaders.Remove(TestAuthenticationHandler.UserIdHeader);
        client.DefaultRequestHeaders.Remove(TestAuthenticationHandler.RoleHeader);

        HttpResponseMessage oldLoginResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new LoginHttpRequest(email, oldPassword));
        HttpResponseMessage newLoginResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new LoginHttpRequest(email, newPassword));

        Assert.Equal(HttpStatusCode.Unauthorized, oldLoginResponse.StatusCode);
        Assert.Equal(HttpStatusCode.OK, newLoginResponse.StatusCode);
    }

    [RequiresDockerFact]
    public async Task AdminLessonsImport_HandlesConcurrentLegacyRetriesAndUpdatesExportedId() {
        using HttpClient registration = testAuthFactory.CreateClient();
        using HttpResponseMessage registered = await registration.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest($"academy-{Guid.NewGuid():N}@example.com", "Password123!", "ru"));
        registered.EnsureSuccessStatusCode();
        JsonElement account = await registered.Content.ReadFromJsonAsync<JsonElement>(JsonOptions);
        Guid userId = account["user"].GetProperty("id").GetGuid();
        using HttpClient client = CreateTestUserClient(testAuthFactory, userId);
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);

        string category = $"new-{Guid.NewGuid():N}";
        var article = new AdminLessonImportItemHttpRequest($"Lesson {Guid.NewGuid():N}", "<p>Body</p>", Summary: null,
            "ru", category, "Beginner", 3, 0, CategoryLabel: "Новая категория", CategoryIcon: "eco", CategoryColor: "green");

        async Task<JsonElement> ImportAsync(AdminLessonImportItemHttpRequest entry) {
            using HttpResponseMessage response = await PostWithIdempotencyAsync(client, "/api/v1/admin/lessons/import",
                new AdminLessonsImportHttpRequest(1, [entry]));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>(JsonOptions);
        }

        JsonElement[] attempts = await Task.WhenAll(ImportAsync(article), ImportAsync(article));
        Guid id = attempts[0]["lessons"][0].GetProperty("id").GetGuid();
        Assert.Equal(id, attempts[1]["lessons"][0].GetProperty("id").GetGuid());
        Assert.Equal(1, attempts.Sum(item => item.GetProperty("createdCount").GetInt32()));
        Assert.Equal(1, attempts.Sum(item => item.GetProperty("unchangedCount").GetInt32()));
        JsonElement update = await ImportAsync(article with { Id = id, Title = "Updated " + article.Title, CategoryLabel = null });
        Assert.Equal(1, update.GetProperty("updatedCount").GetInt32());

        using HttpClient reader = CreateTestUserClient(testAuthFactory, userId);
        JsonElement page = await reader.GetFromJsonAsync<JsonElement>(
            $"/api/v1/lessons?locale=ru&categoryKey={category}&unreadOnly=true&separateNext=true", JsonOptions);
        Assert.Equal(id, page.GetProperty("nextLesson").GetProperty("id").GetGuid());
        Assert.Equal(0, page.GetProperty("totalCount").GetInt32());
        JsonElement progress = page.GetProperty("categoryProgress").EnumerateArray()
            .Single(row => string.Equals(row.GetProperty("category").GetString(), category, StringComparison.Ordinal));
        Assert.Equal("Новая категория", progress.GetProperty("label").GetString());
        Assert.Equal(1, progress.GetProperty("totalCount").GetInt32());
    }

    [RequiresDockerFact]
    public async Task AdminLessonsImport_WithAdminRole_CreatesLessons() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);
        string title = $"Imported lesson {Guid.NewGuid():N}";

        HttpResponseMessage response = await PostWithIdempotencyAsync(
            client,
            "/api/v1/admin/lessons/import",
            new AdminLessonsImportHttpRequest(
                Version: 1,
                Lessons: [
                    new AdminLessonImportItemHttpRequest(
                        Title: title,
                        Content: "<h2>Balanced plate</h2><p>Use a practical structure.</p>",
                        Summary: "A short practical lesson.",
                        Locale: "en",
                        Category: "NutritionBasics",
                        Difficulty: "Beginner",
                        EstimatedReadMinutes: 3,
                        SortOrder: 10),
                ]));
        using var importJson = JsonDocument.Parse(await response.Content.ReadAsStringAsync());

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(1, importJson.RootElement.GetProperty("importedCount").GetInt32());
        Assert.Equal(title, importJson.RootElement["lessons"][0]["title"].GetString());

        HttpResponseMessage getResponse = await client.GetAsync("/api/v1/admin/lessons");
        using var listJson = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync());
        JsonElement importedLesson = listJson.RootElement.EnumerateArray()
            .SingleOrDefault(lesson => string.Equals(
                lesson.GetProperty("title").GetString(),
                title,
                StringComparison.Ordinal));

        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        Assert.Equal(title, importedLesson.GetProperty("title").GetString());
        Assert.Equal("en", importedLesson.GetProperty("locale").GetString());
        Assert.Equal("NutritionBasics", importedLesson.GetProperty("category").GetString());
    }

    [RequiresDockerFact]
    public async Task ChangePassword_WithImpersonatedUser_ReturnsForbiddenErrorContract() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.ImpersonationHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.ImpersonationActorUserIdHeader, Guid.NewGuid().ToString());

        HttpResponseMessage response = await client.PatchAsJsonAsync(
            "/api/v1/users/password",
            new ChangePasswordHttpRequest("Password123!", "Password456!"));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Authentication.ImpersonationActionForbidden", payload.Error);
        Assert.False(string.IsNullOrWhiteSpace(payload.TraceId));
    }

    [RequiresDockerTheory]
    [InlineData("POST", "/api/v1/auth/google/link")]
    [InlineData("PUT", "/api/v1/notifications/push/subscription")]
    [InlineData("DELETE", "/api/v1/notifications/push/subscription")]
    public async Task DurableIdentityAndNotificationChannelMutations_WithImpersonatedUser_ReturnForbidden(
        string method,
        string route) {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.ImpersonationHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.ImpersonationActorUserIdHeader, Guid.NewGuid().ToString());
        using var request = new HttpRequestMessage(new HttpMethod(method), route) {
            Content = JsonContent.Create(new { }),
        };

        HttpResponseMessage response = await client.SendAsync(request);
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Authentication.ImpersonationActionForbidden", payload.Error);
    }
}
