using System.Net;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class CycleEpisodeConcurrencyTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task ConcurrentEditsOfDifferentEpisodes_RejectOverlapAtProfileBoundaryAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        var owner = User.Create($"cycle-{Guid.NewGuid():N}@example.com", "hash");
        owner.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true,
            PrivacyNoticeVersions.Current, DateTime.UtcNow);
        var date = new DateOnly(2026, 4, 1);
        var profile = CycleProfile.Create(owner.Id, date);
        MenstrualEpisode left = profile.ConfirmPeriodStart(date);
        MenstrualEpisode right = profile.ConfirmPeriodStart(date.AddDays(14));
        db.AddRange(owner, profile);
        await db.SaveChangesAsync();

        using HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;

        // Each range is valid against the original pair, but the two edits together would overlap.
        await using IDbContextTransaction edit = await db.Database.BeginTransactionAsync(token);
        profile.UpdateMenstrualEpisode(left.Id, date, date.AddDays(8));
        db.Update(profile);
        await db.SaveChangesAsync(token);
        string route = $"/api/v1/cycles/{profile.Id.Value}/menstrual-episodes/{right.Id.Value}";
        var start = new DateTime(2026, 4, 8, 0, 0, 0, DateTimeKind.Utc);
        var request = new UpdateMenstrualEpisodeHttpRequest(start, start.AddDays(7));
        Task<HttpResponseMessage> staleWrite = client.PutAsJsonAsync(route, request, token);
        bool blocked;
        try {
            blocked = await TransactionWait.ObserveAsync(db, staleWrite, token);
        } finally {
            await edit.CommitAsync(token);
        }

        using HttpResponseMessage result = await staleWrite;
        Assert.True(blocked, $"Expected a competing cycle edit, got {result.StatusCode}.");
        Assert.Equal(HttpStatusCode.Conflict, result.StatusCode);
        using HttpResponseMessage retry = await client.PutAsJsonAsync(route, request, token);
        Assert.Equal(HttpStatusCode.BadRequest, retry.StatusCode);

        List<MenstrualEpisode> stored = await db.Set<MenstrualEpisode>().AsNoTracking()
            .Where(episode => episode.CycleProfileId == profile.Id)
            .OrderBy(episode => episode.StartDate)
            .ToListAsync(token);
        Assert.Collection(stored,
            first => Assert.Equal((date, (DateOnly?)date.AddDays(8)), (first.StartDate, first.EndDate)),
            second => Assert.Equal((date.AddDays(14), (DateOnly?)null), (second.StartDate, second.EndDate)));
    }
}
