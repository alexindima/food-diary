using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

[ExcludeFromCodeCoverage]
internal sealed record DiaryTransferRace(User Source, User Target) {
    public static async Task<DiaryTransferRace> SeedAsync(FoodDiaryDbContext db) {
        var source = User.CreateTelegram(Random.Shared.NextInt64(1_000_000, 900_000_000), "test");
        var target = User.Create($"transfer-{Guid.NewGuid():N}@example.com", "test");
        target.SetEmailConfirmed(isConfirmed: true);
        DateTime now = DateTime.UtcNow;
        source.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        target.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        db.Users.AddRange(source, target);
        await db.SaveChangesAsync();
        return new DiaryTransferRace(source, target);
    }

    public async Task TransferAsync(IServiceProvider rootProvider, CancellationToken cancellationToken) {
        Result<TelegramDiaryPreview> result = await TryTransferAsync(rootProvider, cancellationToken);
        Assert.True(result.IsSuccess, result.Error.Message);
    }

    public async Task AssertBlockedAsync(IServiceProvider rootProvider, CancellationToken cancellationToken) {
        Result<TelegramDiaryPreview> result = await TryTransferAsync(rootProvider, cancellationToken);
        Assert.True(result.IsFailure);
        Assert.Equal("User.TelegramDiaryTransferUnavailable", result.Error.Code);
    }

    private async Task<Result<TelegramDiaryPreview>> TryTransferAsync(IServiceProvider rootProvider, CancellationToken cancellationToken) {
        await using AsyncServiceScope scope = rootProvider.CreateAsyncScope();
        IAtomicCommandExecutor executor = scope.ServiceProvider.GetRequiredService<IAtomicCommandExecutor>();
        IUserTelegramDiaryTransfer transfer = scope.ServiceProvider.GetRequiredService<IUserTelegramDiaryTransfer>();
        var proof = new TelegramDiaryProof(Source.Id, Source.SecurityVersion, Target.Id,
            Target.SecurityVersion, Target.Email!, AdminTargetConfirmed: false);
        return await executor.ExecuteAsync(
            token => transfer.TransferAsync(proof, useTelegramGoals: false, token), cancellationToken);
    }
}
