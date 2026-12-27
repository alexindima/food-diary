using System.Globalization;
using System.Net;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class CycleExportConfirmationApiTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    private const string Export = "/api/v1/export/cycle/sensitive";
    private const string Issue = Export + "/code";
    private const string From = "2026-04-01";
    private const string To = "2026-04-20";
    private const string PrivateNote = "not in the standard CSV";
    private readonly ICycleExportCodeDelivery _delivery = Substitute.For<ICycleExportCodeDelivery>();

    [RequiresDockerFact]
    public async Task PasswordlessExport_BindsEmailOrTelegramToOneOwnerRangeAndDownloadAsync() {
        await using WebApplicationFactory<Program> app = CreateApp();
        await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User email = CreateEmailAccount();
        var telegram = User.CreateTelegram(5290827841L, "inaccessible");
        await SeedAsync(db, email, telegram);
        foreach ((User owner, User other, string channel, string destination) in new[] {
            (email, telegram, "email", email.Email!),
            (telegram, email, "telegram", telegram.TelegramUserId!.Value.ToString(CultureInfo.InvariantCulture)),
        }) {
            using HttpClient client = CreateClient(app, owner);
            string code = string.Empty;
            _delivery.SendAsync(channel, destination, Arg.Any<string?>(), Arg.Do<string>(value => code = value),
                new DateOnly(2026, 4, 1), new DateOnly(2026, 4, 20), Arg.Any<CancellationToken>()).Returns(returnThis: true);
            var request = new { channel, dateFrom = From, dateTo = To, timeZoneOffsetMinutes = -180 };
            using HttpResponseMessage issued = await client.PostAsJsonAsync(Issue, request);
            Assert.Equal(HttpStatusCode.OK, issued.StatusCode);
            CycleExportCodeHttpResponse challenge = Assert.IsType<CycleExportCodeHttpResponse>(
                await issued.Content.ReadFromJsonAsync<CycleExportCodeHttpResponse>());
            Assert.NotEqual(Guid.Empty, challenge.ChallengeId);
            Assert.Equal(300, challenge.ExpiresInSeconds);
            Assert.Equal(60, challenge.ResendAfterSeconds);
            Assert.Matches("^[0-9]{6}$", code);
            Assert.True(issued.Headers.CacheControl?.NoStore);
            using HttpResponseMessage tooSoon = await client.PostAsJsonAsync(Issue, request);
            Assert.Equal(HttpStatusCode.TooManyRequests, tooSoon.StatusCode);

            var proof = new {
                channel,
                request.dateFrom,
                request.dateTo,
                request.timeZoneOffsetMinutes,
                challenge.ChallengeId,
                confirmationCode = code,
            };
            using HttpResponseMessage mixed = await client.PostAsJsonAsync(Export, new {
                proof.channel,
                proof.dateFrom,
                proof.dateTo,
                proof.timeZoneOffsetMinutes,
                proof.ChallengeId,
                proof.confirmationCode,
                currentPassword = "fixture-password",
            });
            Assert.Equal(HttpStatusCode.BadRequest, mixed.StatusCode);
            using HttpClient wrongClient = CreateClient(app, other);
            using HttpResponseMessage wrongOwner = await wrongClient.PostAsJsonAsync(Export, proof);
            Assert.Equal(HttpStatusCode.BadRequest, wrongOwner.StatusCode);
            using HttpResponseMessage changed = await client.PostAsJsonAsync(Export, proof with { dateTo = "2026-04-21" });
            Assert.Equal(HttpStatusCode.BadRequest, changed.StatusCode);
            using HttpResponseMessage wrongOffset = await client.PostAsJsonAsync(Export, proof with { timeZoneOffsetMinutes = 0 });
            Assert.Equal(HttpStatusCode.BadRequest, wrongOffset.StatusCode);
            string wrongCode = string.Equals(code, "123456", StringComparison.Ordinal) ? "000000" : "123456";
            using HttpResponseMessage wrong = await client.PostAsJsonAsync(Export, proof with { confirmationCode = wrongCode });
            Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
            Assert.Contains("CycleExport.InvalidCode", await wrong.Content.ReadAsStringAsync(), StringComparison.Ordinal);

            using HttpResponseMessage csv = await client.PostAsJsonAsync(Export, proof);
            Assert.Equal(HttpStatusCode.OK, csv.StatusCode);
            Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
            Assert.Contains(PrivateNote, await csv.Content.ReadAsStringAsync(), StringComparison.Ordinal);
            using HttpResponseMessage replay = await client.PostAsJsonAsync(Export, proof);
            Assert.Equal(HttpStatusCode.BadRequest, replay.StatusCode);
        }
    }

    [RequiresDockerFact]
    public async Task PasswordAndStandardExport_KeepTheirOwnAccessRulesAsync() {
        await using WebApplicationFactory<Program> app = CreateApp();
        await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = CreateEmailAccount();
        owner.CompletePasswordReset(new TestPasswordHasher().Hash("fixture-password"));
        await SeedAsync(db, owner);
        using HttpClient client = CreateClient(app, owner);
        using HttpResponseMessage ordinary = await client.GetAsync($"/api/v1/export/cycle?dateFrom={From}&dateTo={To}");
        Assert.Equal(HttpStatusCode.OK, ordinary.StatusCode);
        Assert.DoesNotContain(PrivateNote, await ordinary.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        using HttpResponseMessage issue = await client.PostAsJsonAsync(Issue, new { dateFrom = From, dateTo = To, channel = "email" });
        Assert.Equal(HttpStatusCode.BadRequest, issue.StatusCode);
        Assert.Contains("CycleExport.Unavailable", await issue.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Empty(_delivery.ReceivedCalls());
        using HttpResponseMessage mixed = await client.PostAsJsonAsync(Export, new {
            dateFrom = From,
            dateTo = To,
            currentPassword = "fixture-password",
            challengeId = Guid.NewGuid(),
            confirmationCode = "123456",
            channel = "email",
        });
        Assert.Equal(HttpStatusCode.BadRequest, mixed.StatusCode);
        using HttpResponseMessage password = await client.PostAsJsonAsync(Export,
            new { dateFrom = From, dateTo = To, currentPassword = "fixture-password" });
        Assert.Equal(HttpStatusCode.OK, password.StatusCode);
        Assert.Contains(PrivateNote, await password.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [RequiresDockerFact]
    public async Task UnverifiedContactsAndImpersonation_CannotRequestCodesAsync() {
        await using WebApplicationFactory<Program> app = CreateApp();
        await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var owner = User.Create($"unverified-{Guid.NewGuid():N}@example.com", "inaccessible", hasPassword: false);
        owner.LinkTelegram(5290827842L);
        await SeedAsync(db, owner);
        using HttpClient client = CreateClient(app, owner);
        var request = new { dateFrom = From, dateTo = To, channel = "email" };
        using HttpResponseMessage email = await client.PostAsJsonAsync(Issue, request);
        Assert.Equal(HttpStatusCode.BadRequest, email.StatusCode);
        using HttpResponseMessage telegram = await client.PostAsJsonAsync(Issue, request with { channel = "telegram" });
        Assert.Equal(HttpStatusCode.BadRequest, telegram.StatusCode);
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.ImpersonationHeader, "true");
        using HttpResponseMessage impersonation = await client.PostAsJsonAsync(Issue, request);
        Assert.Equal(HttpStatusCode.Forbidden, impersonation.StatusCode);
        Assert.Empty(_delivery.ReceivedCalls());
    }

    private WebApplicationFactory<Program> CreateApp() =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services => {
            services.RemoveAll<ICycleExportCodeDelivery>();
            services.AddSingleton(_delivery);
        }));

    private static HttpClient CreateClient(WebApplicationFactory<Program> app, User owner) {
        HttpClient client = app.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        return client;
    }

    private static User CreateEmailAccount() {
        var user = User.Create($"export-{Guid.NewGuid():N}@example.com", "inaccessible", hasPassword: false);
        user.SetEmailConfirmed(isConfirmed: true);
        return user;
    }

    private static async Task SeedAsync(FoodDiaryDbContext db, params User[] users) {
        foreach (User owner in users) {
            owner.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
            var date = new DateOnly(2026, 4, 1);
            var profile = CycleProfile.Create(owner.Id, date);
            profile.SetDayNotes(date, PrivateNote);
            db.AddRange(owner, profile);
        }
        await db.SaveChangesAsync();
    }
}
