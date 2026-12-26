using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Ai.Contracts.Queries.GetCompletedFoodRecognition;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Application.Queries.GetCompletedFoodRecognition;

public sealed class GetCompletedFoodRecognitionQueryHandler(IFoodRecognitionJobReader jobs)
    : IRequestHandler<GetCompletedFoodRecognitionQuery, Result<CompletedFoodRecognitionModel>> {
    public async Task<Result<CompletedFoodRecognitionModel>> Handle(GetCompletedFoodRecognitionQuery request, CancellationToken cancellationToken) {
        Guid ownerId = request.UserId;
        Guid recognitionId = request.JobId;
        var userId = new UserId(ownerId);
        var jobId = new FoodRecognitionJobId(recognitionId);
        FoodRecognitionJobModel? job = await jobs.GetAsync(userId, jobId, cancellationToken);
        if (job is null || job.UserId != userId.Value || job.Id != jobId.Value) {
            return Result.Failure<CompletedFoodRecognitionModel>(new Error("Ai.RecognitionNotFound", "Recognition result was not found.", ErrorKind.NotFound));
        }
        return FoodRecognitionResult.Decode(job) switch {
            FoodRecognitionResult.Pending => Result.Failure<CompletedFoodRecognitionModel>(new Error("Ai.RecognitionNotReady", "Recognition has not completed.", ErrorKind.Conflict)),
            FoodRecognitionResult.Ready ready => Result.Success(ToModel(ready)),
            FoodRecognitionResult.Unusable => Result.Failure<CompletedFoodRecognitionModel>(new Error("Ai.RecognitionNotUsable", "Recognition does not contain a complete nutrition result.", ErrorKind.Validation)),
        };
    }

    private static CompletedFoodRecognitionModel ToModel(FoodRecognitionResult.Ready ready) {
        // Match by English name rather than position. Repeated ingredients share ordered label candidates.
        var labels = ready.Vision.Items
            .Where(item => !string.IsNullOrWhiteSpace(item?.NameEn) && !string.IsNullOrWhiteSpace(item.NameLocal))
            .GroupBy(item => item.NameEn.Trim(), item => item.NameLocal!.Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(group => group.Key, group => group.ToArray(), StringComparer.OrdinalIgnoreCase);
        FoodRecognitionJobModel job = ready.Job;
        return new CompletedFoodRecognitionModel(job.Id, job.UserId, job.ImageAssetId, job.Description, job.UpdatedOnUtc,
            [.. ready.Nutrition.Items.Select(item => new CompletedFoodRecognitionItemModel(
                item, labels.GetValueOrDefault(item.Name?.Trim() ?? string.Empty, [])))]);
    }
}
