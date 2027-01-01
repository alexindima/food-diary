using FoodDiary.Modules.Ai.Contracts.Commands.ProcessNextFoodRecognition;
using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Application.Commands.AnalyzeFoodImage;
using FoodDiary.Modules.Ai.Application.Commands.CalculateFoodNutrition;
using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Application.Commands.ProcessNextFoodRecognition;

public sealed class ProcessNextFoodRecognitionCommandHandler(IFoodRecognitionJobStore store, ISender sender)
    : IRequestHandler<ProcessNextFoodRecognitionCommand, bool> {
    public async Task<bool> Handle(ProcessNextFoodRecognitionCommand request, CancellationToken cancellationToken) {
        if (request.RunMaintenance) {
            await store.MaintainAsync(cancellationToken);
        }

        FoodRecognitionClaim? claim = await store.ClaimAsync(cancellationToken);
        if (claim is null) {
            return false;
        }

        FoodRecognitionJobModel job = claim.Job;

        // A claimed operation is never automatically dispatched again: a lost provider response
        // cannot prove that the paid request was not processed. Maintenance marks it interrupted.
        Result<FoodVisionModel> vision = await sender.Send(new AnalyzeFoodImageCommand(
            job.UserId, job.ImageAssetId, job.Description, RequestId(claim, "vision"), job.IsProductLabel, (job.AdditionalImages ?? []).Select(x => x.ImageAssetId).ToArray()), cancellationToken);
        if (vision.IsFailure) {
            await store.CompleteAsync(claim, FoodRecognitionCompletion.VisionFailed(vision.Error.Code), cancellationToken);
            return true;
        }
        if (FoodRecognitionPolicy.NormalizeVision(vision.Value) is not { } recognized) {
            await store.CompleteAsync(claim, FoodRecognitionCompletion.VisionFailed(AiErrors.InvalidResponse("Invalid food items.").Code), cancellationToken);
            return true;
        }
        if (!await store.SaveVisionAsync(claim, recognized, cancellationToken)) {
            return true;
        }
        if (!FoodRecognitionPolicy.RequiresNutrition(job.IsProductLabel, recognized)) {
            await store.CompleteAsync(claim, FoodRecognitionCompletion.WithoutNutrition, cancellationToken);
            return true;
        }

        Result<FoodNutritionModel> nutrition = await sender.Send(new CalculateFoodNutritionCommand(
            job.UserId, recognized.Items, RequestId(claim, "nutrition")), cancellationToken);
        if (nutrition.IsSuccess) {
            nutrition = FoodNutritionAlignment.Align(recognized.Items, nutrition.Value);
        }
        FoodRecognitionCompletion completion = nutrition.IsSuccess
            ? FoodRecognitionCompletion.WithNutrition(nutrition.Value)
            : FoodRecognitionCompletion.NutritionFailed(nutrition.Error.Code);
        await store.CompleteAsync(claim, completion, cancellationToken);
        return true;
    }

    private static string RequestId(FoodRecognitionClaim claim, string operation) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"food-recognition:{claim.JobId.Value:D}:{claim.ClaimId:D}:{operation}")));
}
