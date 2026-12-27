using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Persistence.PostgreSql;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Ai.Domain.Recognition;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Ai.PersistenceModel;
using System.Text.Json;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.IsMealRecognitionReserved;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FoodDiary.Modules.Ai.Infrastructure.Persistence;

public sealed class FoodRecognitionJobStore(DbContextOptions<AiDbContext> options, TimeProvider timeProvider,
    ISender sender)
    : IFoodRecognitionJobStore, IFoodRecognitionJobReader {
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public Task<Result<FoodRecognitionJobModel>> CreateAsync(FoodRecognitionJobModel job, CancellationToken cancellationToken) =>
        InTransactionAsync((context, token) => CreateCoreAsync(context, job, token), static _ => true, cancellationToken);

    private async Task<Result<FoodRecognitionJobModel>> CreateCoreAsync(
        AiDbContext context, FoodRecognitionJobModel job, CancellationToken cancellationToken) {
        // Lock task id before owner admission: concurrent conflicting owners cannot race the unique key.
        await context.Database.ExecuteSqlAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({MealRecognitionOperationKey.Format(job.Id)}, {MealRecognitionOperationKey.Seed}))", cancellationToken);
        // Serialize admissions per user, including the outstanding-job limit and idempotency check.
        await context.Database.ExecuteSqlAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({job.UserId.ToString()}, 731))", cancellationToken);
        FoodRecognitionJob? existing = await context.Set<FoodRecognitionJob>().AsNoTracking().Include(x => x.AdditionalImages)
            .SingleOrDefaultAsync(x => x.Id == job.Id, cancellationToken);
        if (existing is not null) {
            return existing.UserId.Value == job.UserId && existing.ImageAssetId.Value == job.ImageAssetId && string.Equals(existing.Description, job.Description, StringComparison.Ordinal)
                && existing.IsProductLabel == job.IsProductLabel
                && existing.AdditionalImages.OrderBy(x => x.Position).Select(x => x.ImageAssetId.Value)
                    .SequenceEqual((job.AdditionalImages ?? []).Select(x => x.ImageAssetId))
                ? Result.Success(ToModel(existing))
                : Result.Failure<FoodRecognitionJobModel>(AiErrors.RecognitionConflict());
        }
        // Existing identical jobs still replay above. Once saved to Meals, the ID survives deletion of the job.
        if (await sender.Send(new IsMealRecognitionReservedQuery(job.Id), cancellationToken)) {
            return Result.Failure<FoodRecognitionJobModel>(AiErrors.RecognitionConflict());
        }
        var userId = new UserId(job.UserId);
        int active = await context.Set<FoodRecognitionJob>()
            .CountAsync(x => x.UserId == userId && (x.Status == FoodRecognitionLifecycle.Queued || x.Status == FoodRecognitionLifecycle.Running), cancellationToken);
        if (active >= 2) {
            return Result.Failure<FoodRecognitionJobModel>(AiErrors.RecognitionQueueFull());
        }
        context.Set<FoodRecognitionJob>().Add(new FoodRecognitionJob {
            IsProductLabel = job.IsProductLabel,
            AdditionalImages = [.. (job.AdditionalImages ?? []).Select((image, position) => new FoodRecognitionJobImage {
                JobId = job.Id, ImageAssetId = new ImageAssetId(image.ImageAssetId), ImageUrl = image.ImageUrl, Position = position,
            })],
            Id = job.Id,
            UserId = userId,
            ImageAssetId = new ImageAssetId(job.ImageAssetId),
            ImageUrl = job.ImageUrl,
            Description = job.Description,
            CreatedOnUtc = job.CreatedOnUtc,
            UpdatedOnUtc = job.UpdatedOnUtc,
        });
        await context.SaveChangesAsync(cancellationToken);
        return Result.Success(job);
    }

    public async Task<FoodRecognitionJobModel?> GetAsync(UserId userId, FoodRecognitionJobId jobId, CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        UserId owner = userId;
        FoodRecognitionJob? job = await context.Set<FoodRecognitionJob>().AsNoTracking().Include(x => x.AdditionalImages)
            .SingleOrDefaultAsync(x => x.Id == jobId.Value && x.UserId == owner, cancellationToken);
        return job is null ? null : ToModel(job);
    }

    public async Task<(IReadOnlyList<FoodRecognitionJobModel> Items, int TotalItems)> ListAsync(UserId userId, int page, int limit, bool? isProductLabel, CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        UserId owner = userId;
        DateTime cutoff = timeProvider.GetUtcNow().UtcDateTime.AddDays(-7);
        IQueryable<FoodRecognitionJob> query = context.Set<FoodRecognitionJob>().AsNoTracking()
            .Where(x => x.UserId == owner && x.CreatedOnUtc >= cutoff);
        if (isProductLabel.HasValue) {
            query = query.Where(x => x.IsProductLabel == isProductLabel.Value);
        }
        int totalItems = await query.CountAsync(cancellationToken);
        List<FoodRecognitionJob> jobs = await query.Include(x => x.AdditionalImages)
            .OrderByDescending(x => x.CreatedOnUtc).ThenByDescending(x => x.Id)
            .Skip((page - 1) * limit).Take(limit).ToListAsync(cancellationToken);
        return (jobs.Select(ToModel).ToArray(), totalItems);
    }

    public Task<FoodRecognitionClaim?> ClaimAsync(CancellationToken cancellationToken) =>
        InTransactionAsync(ClaimCoreAsync, static claim => claim is not null, cancellationToken);

    private async Task<FoodRecognitionClaim?> ClaimCoreAsync(AiDbContext context, CancellationToken cancellationToken) {
        // Persist Running before any provider call. SKIP LOCKED permits independent worker replicas.
        // Expired work must not be dispatched between maintenance passes.
        DateTime cutoff = QueueCutoff(timeProvider.GetUtcNow().UtcDateTime);
        List<FoodRecognitionJob> jobs = await context.Set<FoodRecognitionJob>().FromSql(
            $"""SELECT * FROM "FoodRecognitionJobs" WHERE "Status" = 'Queued' AND "CreatedOnUtc" >= {cutoff} ORDER BY "CreatedOnUtc", "Id" LIMIT 1 FOR UPDATE SKIP LOCKED""")
            .ToListAsync(cancellationToken);
        FoodRecognitionJob? job = jobs.FirstOrDefault();
        if (job is null) {
            return null;
        }
        await context.Entry(job).Collection(x => x.AdditionalImages).LoadAsync(cancellationToken);
        job.Status = FoodRecognitionLifecycle.Encode(FoodRecognitionLifecycle.Next(
            FoodRecognitionLifecycle.Decode(job.Status), FoodRecognitionAction.Claim)
            ?? throw new InvalidOperationException("Only a queued recognition can be claimed."));
        job.UpdatedOnUtc = timeProvider.GetUtcNow().UtcDateTime;
        var claim = new FoodRecognitionClaim(ToModel(job));
        job.ClaimId = claim.ClaimId;
        await context.SaveChangesAsync(cancellationToken);
        return claim;
    }

    private static DateTime QueueCutoff(DateTime nowUtc) => nowUtc.AddDays(-1);
    private static DateTime CheckpointCutoff(DateTime nowUtc) => nowUtc.AddMinutes(-5);

    private static IQueryable<FoodRecognitionJob> RunningClaim(AiDbContext context, FoodRecognitionClaim claim, DateTime nowUtc) {
        DateTime interrupted = CheckpointCutoff(nowUtc);
        return context.FoodRecognitionJobs.Where(job => job.Id == claim.JobId.Value &&
            job.ClaimId == claim.ClaimId && job.Status == FoodRecognitionLifecycle.Running && job.UpdatedOnUtc > interrupted);
    }

    public async Task<bool> SaveVisionAsync(FoodRecognitionClaim claim, FoodVisionModel vision, CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        string json = JsonSerializer.Serialize(vision, JsonOptions);
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        string target = FoodRecognitionLifecycle.Encode(FoodRecognitionLifecycle.Next(
            FoodRecognitionStatus.Running, FoodRecognitionAction.CheckpointVision)!.Value);
        return await RunningClaim(context, claim, now)
            .ExecuteUpdateAsync(set => set.SetProperty(x => x.Status, target).SetProperty(x => x.VisionJson, json).SetProperty(x => x.UpdatedOnUtc, now),
                cancellationToken) == 1;
    }

    public async Task CompleteAsync(FoodRecognitionClaim claim, FoodRecognitionCompletion completion, CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        string? json = completion.Nutrition is null ? null : JsonSerializer.Serialize(completion.Nutrition, JsonOptions);
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        string status = completion.Status;
        await RunningClaim(context, claim, now)
            .ExecuteUpdateAsync(set => set.SetProperty(x => x.Status, status)
                .SetProperty(x => x.NutritionJson, json).SetProperty(x => x.ErrorCode, completion.ErrorCode)
                .SetProperty(x => x.NutritionErrorCode, completion.NutritionErrorCode).SetProperty(x => x.UpdatedOnUtc, now),
                cancellationToken);
    }

    public async Task<Result> DeleteCompletedAsync(UserId userId, FoodRecognitionJobId jobId, CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        UserId owner = userId;
        int deleted = await context.Set<FoodRecognitionJob>()
            .Where(x => x.Id == jobId.Value && x.UserId == owner && (x.Status == FoodRecognitionLifecycle.Succeeded || x.Status == FoodRecognitionLifecycle.Failed))
            .ExecuteDeleteAsync(cancellationToken);
        if (deleted > 0) {
            return Result.Success();
        }
        bool exists = await context.Set<FoodRecognitionJob>()
            .AnyAsync(x => x.Id == jobId.Value && x.UserId == owner, cancellationToken);
        return exists ? Result.Failure(AiErrors.RecognitionInProgress()) : Result.Failure(AiErrors.RecognitionNotFound());
    }

    public async Task MaintainAsync(CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        DateTime interrupted = CheckpointCutoff(now);
        DateTime queued = QueueCutoff(now);
        DateTime retention = now.AddDays(-7);
        string interruptedStatus = FoodRecognitionLifecycle.Encode(FoodRecognitionLifecycle.Next(
            FoodRecognitionStatus.Running, FoodRecognitionAction.Interrupt)!.Value);
        await context.Set<FoodRecognitionJob>()
            .Where(x => (x.Status == FoodRecognitionLifecycle.Running && x.UpdatedOnUtc <= interrupted) || (x.Status == FoodRecognitionLifecycle.Queued && x.CreatedOnUtc < queued))
            .ExecuteUpdateAsync(set => set.SetProperty(x => x.Status, interruptedStatus)
                .SetProperty(x => x.ErrorCode, "Ai.RecognitionInterrupted").SetProperty(x => x.UpdatedOnUtc, now), cancellationToken);
        await context.Set<FoodRecognitionJob>()
            .Where(x => x.UpdatedOnUtc < retention && (x.Status == FoodRecognitionLifecycle.Succeeded || x.Status == FoodRecognitionLifecycle.Failed))
            .ExecuteDeleteAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<FoodRecognitionJobUpdate>> GetUpdatesAsync(DateTime sinceUtc, CancellationToken cancellationToken) {
        var context = new AiDbContext(options);
        await using IAsyncDisposable contextDisposal = context;
        return await context.Set<FoodRecognitionJob>().AsNoTracking().Where(x => x.UpdatedOnUtc >= sinceUtc)
            .Select(x => new FoodRecognitionJobUpdate(x.Id, x.UserId.Value)).ToListAsync(cancellationToken);
    }

    private static FoodRecognitionJobModel ToModel(FoodRecognitionJob job) => new(
        job.Id, job.UserId.Value, job.ImageAssetId.Value, job.ImageUrl, job.Description, job.Status, job.CreatedOnUtc, job.UpdatedOnUtc,
        job.VisionJson is null ? null : JsonSerializer.Deserialize<FoodVisionModel>(job.VisionJson, JsonOptions),
        job.NutritionJson is null ? null : JsonSerializer.Deserialize<FoodNutritionModel>(job.NutritionJson, JsonOptions),
        job.ErrorCode, job.NutritionErrorCode, job.IsProductLabel,
        job.AdditionalImages.OrderBy(x => x.Position).Select(x => new FoodRecognitionImageModel(x.ImageAssetId.Value, x.ImageUrl)).ToArray());

    private async Task<T> InTransactionAsync<T>(
        Func<AiDbContext, CancellationToken, Task<T>> action, Func<T, bool> requiresCommit, CancellationToken cancellationToken) {
        var strategyContext = new AiDbContext(options);
        await using IAsyncDisposable strategyDisposal = strategyContext;
        IExecutionStrategy strategy = strategyContext.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () => {
            var context = new AiDbContext(options);
            await using IAsyncDisposable contextDisposal = context;
            IDbContextTransaction transaction = await context.Database.BeginTransactionAsync(cancellationToken);
            await using IAsyncDisposable transactionDisposal = transaction;
            T result = await action(context, cancellationToken);
            if (requiresCommit(result)) {
                await VerifiedTransactionCommit.CommitAsync(transaction, cancellationToken);
            } else {
                // Only an empty claim has no writes. Avoid allocating a PostgreSQL transaction ID to verify it.
                await transaction.RollbackAsync(cancellationToken);
            }
            return result;
        });
    }
}
