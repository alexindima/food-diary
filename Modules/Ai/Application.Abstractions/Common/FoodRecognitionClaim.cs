using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Ai.Application.Abstractions.Common;

// The public job ID may be reused after deletion. A worker owns only the claim persisted for its run.
public sealed class FoodRecognitionClaim(FoodRecognitionJobModel job) {
    public FoodRecognitionJobModel Job { get; } = job;
    public FoodRecognitionJobId JobId { get; } = new(job.Id);
    public Guid ClaimId { get; } = Guid.NewGuid();
}
