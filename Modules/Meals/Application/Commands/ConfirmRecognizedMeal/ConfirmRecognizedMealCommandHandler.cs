using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Queries.GetReviewedFoodRecognitionSource;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Application.Mappings;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.ConfirmRecognizedMeal;

public sealed class ConfirmRecognizedMealCommandHandler(
    IMealRecognitionTransactionRunner transactions,
    IMealRecognitionReceiptRepository receipts,
    IMealProjectionReadRepository meals,
    ISender recognitionResults,
    IRequestHandler<CreateMealCommand, Result<MealModel>> createMeal,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider timeProvider) : ICommandHandler<ConfirmRecognizedMealCommand, Result<MealModel>> {
    public async Task<Result<MealModel>> Handle(ConfirmRecognizedMealCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<MealModel>(owner.Error);
        }

        CreateMealCommand meal = command.Meal;
        if (command.OperationId == Guid.Empty || meal.Date.Kind != DateTimeKind.Utc) {
            return Failure("Meal.InvalidRecognitionOperation", "An operation ID and UTC meal time are required.", ErrorKind.Validation);
        }
        if (meal.Items is not [] || meal.AiSessions is not [{ } session] ||
            !EnumValueParser.TryParse(session.Source, out AiRecognitionSource source) || !Enum.IsDefined(source) ||
            !(await new CreateMealCommandValidator().ValidateAsync(meal, cancellationToken)).IsValid) {
            return InvalidResult();
        }
        bool photo = source == AiRecognitionSource.Photo;
        if (photo ? session.ImageAssetId is null || session.ImageAssetId != meal.ImageAssetId
            : session.ImageAssetId.HasValue || meal.ImageAssetId.HasValue || !string.IsNullOrWhiteSpace(meal.ImageUrl)) {
            return InvalidResult();
        }

        // An owned asset determines the URL. Signed URLs may change when reopening a pending operation.
        meal = meal with {
            Date = new DateTime(meal.Date.Ticks / TimeSpan.TicksPerMicrosecond * TimeSpan.TicksPerMicrosecond, DateTimeKind.Utc),
            ImageUrl = null,
        };
        string fingerprint = Fingerprint(meal);
        return await transactions.ExecuteSerializedAsync(owner.Value, async token => {
            Result<UserId> access = await CurrentUserAccessResolver.ResolveAsync(owner.Value, currentUserAccessService, token);
            if (access.IsFailure) {
                return Result.Failure<MealModel>(access.Error);
            }
            if (photo) {
                await transactions.LockOperationAsync(command.OperationId, token);
            }
            MealRecognitionReceipt? existing = await receipts.FindByRecognitionAsync(owner.Value, command.OperationId, token);
            if (existing is not null) {
                if (!existing.Matches(owner.Value, command.OperationId, meal.Date, fingerprint)) {
                    return Failure("Meal.RecognitionConflict", "The recognition was already saved with different input.", ErrorKind.Conflict);
                }
                return await ReplayAsync(existing, token);
            }
            if (photo) {
                // The original nutrition attempt may have failed before a separate review or recalculation.
                Result<Guid> image = await recognitionResults.Send(
                    new GetReviewedFoodRecognitionSourceQuery(owner.Value.Value, command.OperationId), token);
                if (image.IsFailure) {
                    return Result.Failure<MealModel>(image.Error);
                }
                if (image.Value == Guid.Empty || image.Value != session.ImageAssetId) {
                    return InvalidResult();
                }
            }
            // Validate the job as provenance only. The user's reviewed portions are authoritative.
            Result<MealModel> created = await createMeal.Handle(meal, token);
            if (created.IsFailure) {
                return created;
            }
            var mealId = new MealId(created.Value.Id);
            uint version = await transactions.FlushCreatedMealAsync(mealId, owner.Value, token);
            // Only an owned completed job may reserve a global AI job ID. For text/voice the
            // public key is scoped by (UserId, RecognitionId), and the internal PK is random.
            var receipt = MealRecognitionReceipt.Create(photo ? command.OperationId : Guid.NewGuid(), owner.Value,
                command.OperationId, mealId, version, meal.Date, timeProvider.GetUtcNow().UtcDateTime, TimeSpan.FromHours(24), fingerprint);
            await receipts.AddAsync(receipt, token);
            return created;
        }, cancellationToken);
    }

    private async Task<Result<MealModel>> ReplayAsync(MealRecognitionReceipt receipt, CancellationToken cancellationToken) {
        if (receipt.UndoneAtUtc.HasValue) {
            return Deleted();
        }
        (Meal Meal, uint Version)? locked = await receipts.LockMealForUndoAsync(receipt.UserId, receipt.MealId, cancellationToken);
        if (locked is null) {
            return Deleted();
        }
        if (locked.Value.Meal.UserId != receipt.UserId || locked.Value.Meal.Id != receipt.MealId || locked.Value.Version != receipt.MealVersion) {
            return Failure("Meal.RecognitionConflict", "The saved meal has been edited. Reload it before continuing.", ErrorKind.Conflict);
        }
        MealProjectionReadModel? current = await meals.GetByIdMealProjectionAsync(receipt.MealId, receipt.UserId, cancellationToken);
        return current is null || current.Id != receipt.MealId.Value ? Deleted() : Result.Success(current.ToModel());
    }

    private static string Fingerprint(CreateMealCommand meal) {
        byte[] input = JsonSerializer.SerializeToUtf8Bytes(new {
            meal.Date,
            meal.MealType,
            meal.Comment,
            meal.ImageAssetId,
            meal.AiSessions,
            meal.IsNutritionAutoCalculated,
            meal.ManualCalories,
            meal.ManualProteins,
            meal.ManualFats,
            meal.ManualCarbs,
            meal.ManualFiber,
            meal.ManualAlcohol,
            meal.PreMealSatietyLevel,
            meal.PostMealSatietyLevel,
        });
        return "v1:" + Convert.ToHexStringLower(SHA256.HashData(input));
    }

    private static Result<MealModel> InvalidResult() =>
        Failure("Meal.InvalidRecognitionResult", "One valid, reviewed recognition is required.", ErrorKind.Validation);

    private static Result<MealModel> Deleted() =>
        Failure("Meal.RecognitionDeleted", "The saved meal has already been deleted.", ErrorKind.Conflict);

    private static Result<MealModel> Failure(string code, string message, ErrorKind kind) =>
        Result.Failure<MealModel>(new Error(code, message, kind));
}
