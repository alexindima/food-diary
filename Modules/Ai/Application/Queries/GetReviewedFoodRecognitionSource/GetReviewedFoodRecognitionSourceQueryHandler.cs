using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Contracts.Queries.GetReviewedFoodRecognitionSource;
using FoodDiary.Modules.Ai.Domain.Recognition;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Queries.GetReviewedFoodRecognitionSource;

public sealed class GetReviewedFoodRecognitionSourceQueryHandler(IFoodRecognitionJobReader jobs)
    : IRequestHandler<GetReviewedFoodRecognitionSourceQuery, Result<Guid>> {
    public async Task<Result<Guid>> Handle(GetReviewedFoodRecognitionSourceQuery request, CancellationToken cancellationToken) {
        Guid ownerId = request.UserId;
        Guid recognitionId = request.JobId;
        if (ownerId == Guid.Empty || recognitionId == Guid.Empty) {
            return Result.Failure<Guid>(AiErrors.RecognitionNotFound());
        }
        FoodRecognitionJobModel? job = await jobs.GetAsync(new UserId(ownerId), new FoodRecognitionJobId(recognitionId), cancellationToken);
        if (job is null || job.UserId != ownerId || job.Id != recognitionId) {
            return Result.Failure<Guid>(AiErrors.RecognitionNotFound());
        }
        FoodRecognitionStatus status = FoodRecognitionLifecycle.Decode(job.Status);
        if (FoodRecognitionLifecycle.IsPending(status)) {
            return Result.Failure<Guid>(new Error("Ai.RecognitionNotReady", "Recognition has not completed.", ErrorKind.Conflict));
        }
        // Reviewed nutrition may come from a separate calculation after the original estimate failed.
        if (status != FoodRecognitionStatus.Succeeded || job.IsProductLabel || job.ErrorCode is not null ||
            job.ImageAssetId == Guid.Empty || job.Vision is not { Items.Count: > 0, ProductLabel: null } vision ||
            FoodRecognitionPolicy.NormalizeVision(vision) is null) {
            return Result.Failure<Guid>(new Error("Ai.RecognitionNotUsable", "Recognition does not contain a valid food photo result.", ErrorKind.Validation));
        }
        return Result.Success(job.ImageAssetId);
    }
}
