using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class AccountCalendarEvaluationTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Reactivation_RequeuesCalendarEvaluationCompletedWhileAccountWasUnavailableAsync(bool deleted) {
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity account = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        var userId = new UserId(account.Id);
        using HttpResponseMessage calendar = await browser.PatchAsJsonAsync("/api/v1/users/info", new { timeZoneId = "Asia/Tbilisi" });
        calendar.EnsureSuccessStatusCode();

        using HttpClient admin = CookieAuthenticationScenario.CreateBrowser(factory);
        string path = $"/api/v1/admin/users/{account.Id}";
        if (deleted) {
            using HttpResponseMessage delete = await browser.DeleteAsync("/api/v1/users");
            delete.EnsureSuccessStatusCode();
        } else {
            await CookieAuthenticationScenario.CreateAdministratorAsync(factory, admin);
            using HttpResponseMessage deactivate = await admin.PatchAsJsonAsync(path, new { isActive = false });
            deactivate.EnsureSuccessStatusCode();
        }

        await ProcessDueEvaluationsAsync();
        await using AsyncServiceScope read = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = read.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var requests = db.AchievementEvaluationOutbox.AsNoTracking()
            .Where(message => message.UserId == userId)
            .Select(message => new { message.Revision, message.ProcessedOnUtc });
        var skipped = await requests.SingleAsync();
        Assert.NotNull(skipped.ProcessedOnUtc);

        if (deleted) {
            using HttpResponseMessage restored = await browser.PostAsJsonAsync("/api/v1/auth/restore",
                new RestoreAccountHttpRequest(account.Email, CookieAuthenticationScenario.Password));
            restored.EnsureSuccessStatusCode();
        } else {
            // Repeating the administrative assignment must not enqueue a second evaluation.
            for (int attempt = 0; attempt < 2; attempt++) {
                using HttpResponseMessage activate = await admin.PatchAsJsonAsync(path, new { isActive = true });
                activate.EnsureSuccessStatusCode();
            }
        }

        var pending = await requests.SingleAsync();
        Assert.Equal(skipped.Revision + 1, pending.Revision);
        Assert.Null(pending.ProcessedOnUtc);
        await ProcessDueEvaluationsAsync();
        var processed = await requests.SingleAsync();
        Assert.Equal(pending.Revision, processed.Revision);
        Assert.NotNull(processed.ProcessedOnUtc);
    }

    private async Task ProcessDueEvaluationsAsync() {
        await using AsyncServiceScope worker = factory.Services.CreateAsyncScope();
        await worker.ServiceProvider.GetRequiredService<IAchievementEvaluationOutboxProcessor>().ProcessDueAsync(50);
    }
}
