using System.Data.Common;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class DiaryTransferOwnershipTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(true, false)]
    [InlineData(true, true)]
    [InlineData(false, false)]
    [InlineData(false, true)]
    public async Task MeasurementWrite_AfterTransfer_CannotModifyTheNewOwnersEntryAsync(bool weight, bool delete) {
        var pause = new AfterRead(weight ? "WeightEntries" : "WaistEntries");
        await using WebApplicationFactory<Program> host = WithInterceptor(pause);
        await using AsyncServiceScope observer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        using HttpClient source = Client(host, diary.Source);
        string route = await CreateMeasurementAsync(source, weight);

        pause.Edit = token => diary.TransferAsync(host.Services, token);
        using HttpResponseMessage result = delete
            ? await source.DeleteAsync(route)
            : await source.PutAsJsonAsync(route, Measurement(weight, 72));

        Assert.Null(pause.Edit);
        Assert.Equal(HttpStatusCode.Conflict, result.StatusCode);
        double saved = weight
            ? await db.WeightEntries.Where(entry => entry.UserId == diary.Target.Id).Select(entry => entry.WeightKg).SingleAsync()
            : await db.WaistEntries.Where(entry => entry.UserId == diary.Target.Id).Select(entry => entry.CircumferenceCm).SingleAsync();
        Assert.Equal(70, saved);
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task MeasurementEdit_OverlappingDateCorrection_CannotRestoreTheOldDateAsync(bool weight) {
        var pause = new AfterRead(weight ? "WeightEntries" : "WaistEntries");
        await using WebApplicationFactory<Program> host = WithInterceptor(pause);
        await using AsyncServiceScope observer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        using HttpClient source = Client(host, diary.Source);
        using HttpClient otherDevice = Client(host, diary.Source);
        string route = await CreateMeasurementAsync(source, weight);
        DateTime corrected = MeasurementDate.AddDays(-1);
        pause.Edit = async token => {
            using HttpResponseMessage result = await otherDevice.PutAsJsonAsync(route, Measurement(weight, 70, corrected), token);
            result.EnsureSuccessStatusCode();
        };

        using HttpResponseMessage stale = await source.PutAsJsonAsync(route, Measurement(weight, 72));

        Assert.Null(pause.Edit);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        DateTime saved = weight
            ? await db.WeightEntries.Where(entry => entry.UserId == diary.Source.Id).Select(entry => entry.Date).SingleAsync()
            : await db.WaistEntries.Where(entry => entry.UserId == diary.Source.Id).Select(entry => entry.Date).SingleAsync();
        Assert.Equal(corrected, saved);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DiaryTransfer_ReclaimsPendingUploadButKeepsCompletedPhotoAsync(bool keepPrivate) {
        await using AsyncServiceScope observer = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        string key = $"images/{Guid.NewGuid():N}.webp";
        string completedKey = $"images/{Guid.NewGuid():N}.webp";
        var pending = ImageAsset.Create(diary.Source.Id, key, $"https://example.test/{key}", keepPrivate);
        var completed = ImageAsset.Create(diary.Source.Id, completedKey, $"https://example.test/{completedKey}");
        db.ImageAssets.AddRange(pending, completed);
        await db.SaveChangesAsync();
        using HttpClient source = Client(factory, diary.Source);

        using HttpResponseMessage confirmed = await source.PostAsync($"/api/v1/images/{completed.Id.Value}/confirm", content: null);
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);
        await diary.TransferAsync(factory.Services, CancellationToken.None);

        Assert.True(await db.ImageAssets.AnyAsync(row =>
            row.Id == completed.Id && row.UserId == diary.Target.Id && row.IsConfirmed));
        Assert.False(await db.ImageObjectDeletionOutbox.AnyAsync(row => row.ObjectKey == completedKey && row.IsConfirmed));
        Assert.False(await db.ImageAssets.AnyAsync(row => row.Id == pending.Id));
        Assert.True(await db.ImageObjectDeletionOutbox.AnyAsync(row => row.ObjectKey == key && !row.IsConfirmed));
        Assert.True(await db.ImageObjectDeletionOutbox.AnyAsync(row => row.ObjectKey == key && row.IsConfirmed));
        Assert.Equal(keepPrivate, await db.ImageObjectDeletionOutbox.AnyAsync(row =>
            row.ObjectKey == $"private-confirmed/{key}" && !row.IsConfirmed));

        using HttpResponseMessage late = await source.PostAsync($"/api/v1/images/{pending.Id.Value}/confirm", content: null);
        Assert.Equal(HttpStatusCode.NotFound, late.StatusCode);
    }

    [RequiresDockerFact]
    public async Task DiaryTransfer_WaitsForConfirmationAndMovesTheNewlyConfirmedPhotoAsync() {
        await using AsyncServiceScope observer = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        string key = $"images/{Guid.NewGuid():N}.webp";
        var pending = ImageAsset.Create(diary.Source.Id, key, $"https://example.test/{key}");
        db.ImageAssets.Add(pending);
        await db.SaveChangesAsync();

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;
        await using IDbContextTransaction confirmation = await db.Database.BeginTransactionAsync(token);
        pending.Confirm();
        await db.SaveChangesAsync(token);
        Task transfer = diary.TransferAsync(factory.Services, token);
        bool blocked;
        try {
            blocked = await TransactionWait.ObserveAsync(db, transfer, token);
        } finally {
            await confirmation.CommitAsync(token);
        }
        await transfer;

        Assert.True(blocked);
        Assert.True(await db.ImageAssets.AnyAsync(row =>
            row.Id == pending.Id && row.UserId == diary.Target.Id && row.IsConfirmed, token));
        Assert.False(await db.ImageObjectDeletionOutbox.AnyAsync(row => row.ObjectKey == key, token));
    }

    [RequiresDockerFact]
    public async Task ImageDelete_AfterTransfer_LeavesImageAndDeletionOutboxUntouchedAsync() {
        var pause = new AfterRead("ImageAssets");
        await using WebApplicationFactory<Program> host = WithInterceptor(pause);
        await using AsyncServiceScope observer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        string key = $"images/{Guid.NewGuid():N}.webp";
        var asset = ImageAsset.Create(diary.Source.Id, key, $"https://example.test/{key}");
        asset.Confirm();
        db.ImageAssets.Add(asset);
        await db.SaveChangesAsync();
        using HttpClient source = Client(host, diary.Source);
        string route = $"/api/v1/images/{asset.Id.Value}";

        pause.Edit = token => diary.TransferAsync(host.Services, token);
        using HttpResponseMessage stale = await source.DeleteAsync(route);

        Assert.Null(pause.Edit);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.True(await db.ImageAssets.AnyAsync(row => row.Id == asset.Id && row.UserId == diary.Target.Id));
        Assert.False(await db.ImageObjectDeletionOutbox.AnyAsync(row => row.ObjectKey == key));

        using HttpClient target = Client(host, diary.Target);
        using HttpResponseMessage current = await target.DeleteAsync(route);
        Assert.Equal(HttpStatusCode.NoContent, current.StatusCode);
        Assert.False(await db.ImageAssets.AnyAsync(row => row.Id == asset.Id));
        Assert.True(await db.ImageObjectDeletionOutbox.AnyAsync(row => row.ObjectKey == key));
    }

    private static readonly DateTime MeasurementDate = new(2025, 4, 10, 0, 0, 0, DateTimeKind.Utc);

    private static object Measurement(bool weight, double value, DateTime? date = null) =>
        weight ? new { Date = date ?? MeasurementDate, WeightKg = value }
            : new { Date = date ?? MeasurementDate, CircumferenceCm = value };

    private static async Task<string> CreateMeasurementAsync(HttpClient client, bool weight) {
        string route = weight ? "/api/v1/weight-entries" : "/api/v1/waist-entries";
        using var request = new HttpRequestMessage(HttpMethod.Post, route) {
            Content = JsonContent.Create(Measurement(weight, 70)),
        };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        using HttpResponseMessage result = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Created, result.StatusCode);
        JsonElement entry = await result.Content.ReadFromJsonAsync<JsonElement>();
        return $"{route}/{entry.GetProperty("id").GetGuid()}";
    }

    private static HttpClient Client(WebApplicationFactory<Program> host, User user) {
        HttpClient client = host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        return client;
    }

    private WebApplicationFactory<Program> WithInterceptor(DbCommandInterceptor interceptor) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(interceptor))));

    [ExcludeFromCodeCoverage]
    private sealed class AfterRead(string table) : DbCommandInterceptor {
        public Func<CancellationToken, Task>? Edit { get; set; }

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result,
            CancellationToken cancellationToken = default) {
            // The first request has read its version. Let the concurrent request commit before the first writes.
            if (Edit is { } edit && command.CommandText.Contains($"FROM \"{table}\"", StringComparison.Ordinal)) {
                Edit = null;
                await edit(cancellationToken);
            }
            return result;
        }
    }
}
