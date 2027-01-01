using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;

public sealed class ChangeClientTaskStatusCommandHandler(
    IClientTaskWriteRepository taskRepository,
    IDietologistInvitationCreationRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService,
    INotificationWriter notificationWriter,
    TimeProvider timeProvider,
    IClientTaskMealReader meals,
    IUserCalendarProfileReadService calendars)
    : ICommandHandler<ChangeClientTaskStatusCommand, Result<ClientTaskModel>> {
    public async Task<Result<ClientTaskModel>> Handle(
        ChangeClientTaskStatusCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, currentUserAccessService, cancellationToken: cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ClientTaskModel>(userIdResult);
        }

        Result<ClientTaskId> taskIdResult = DietologistRequiredIdParser.Parse(
            command.TaskId,
            nameof(command.TaskId),
            "Task id must not be empty.",
            value => new ClientTaskId(value));
        if (taskIdResult.IsFailure) {
            return Result.Failure<ClientTaskModel>(taskIdResult.Error);
        }

        ClientTask? task = await taskRepository.GetByIdAsync(
            taskIdResult.Value, asTracking: true, cancellationToken);
        if (task is null || task.ClientUserId != userIdResult.Value) {
            return Result.Failure<ClientTaskModel>(DietologistErrors.InvitationNotFound);
        }

        Result<DietologistInvitation> accessResult = await DietologistAccessPolicy.LockTaskRelationshipAsync(
            invitationRepository, task.DietologistUserId, task.ClientUserId, task, cancellationToken);
        if (accessResult.IsFailure) {
            return Result.Failure<ClientTaskModel>(accessResult.Error);
        }

        ClientTaskStatus previousStatus = task.Status;
        Result<ClientTaskStatus> statusResult = DietologistEnumValueParser.ParseRequired<ClientTaskStatus>(
            command.Status,
            nameof(command.Status),
            "Task status must be Open or Completed.");
        if (statusResult.IsFailure ||
            statusResult.Value is not (ClientTaskStatus.Open or ClientTaskStatus.Completed)) {
            return Result.Failure<ClientTaskModel>(Errors.Validation.Invalid(
                nameof(command.Status),
                "Task status must be Open or Completed."));
        }

        DateTime? expectedRevision = command.ExpectedStatusChangedAtUtc?.ToUniversalTime();
        if (previousStatus == ClientTaskStatus.Cancelled) {
            // A serializable retry may observe a cancellation that won the original write.
            if (expectedRevision.HasValue && expectedRevision != task.StatusChangedAtUtc) {
                return Result.Failure<ClientTaskModel>(DietologistErrors.TaskStatusChanged);
            }
            return Result.Failure<ClientTaskModel>(Errors.Validation.Invalid(
                nameof(command.Status),
                "A cancelled task cannot be changed."));
        }

        ClientTaskStatus requestedStatus = statusResult.Value;
        if ((requestedStatus == ClientTaskStatus.Completed && task.MealType.HasValue) != command.MealId.HasValue ||
            command.MealId == Guid.Empty) {
            return Result.Failure<ClientTaskModel>(DietologistErrors.MealDoesNotMatchTask);
        }
        // Replaying the same transition is safe. Replacing an existing link or undoing a
        // later completion from another tab requires a fresh status revision.
        if (previousStatus == requestedStatus) {
            return task.LinkedMealId?.Value == command.MealId
                ? Result.Success(task.ToModel(timeProvider.GetUtcNow().UtcDateTime, accessResult.Value.ShareMeals))
                : Result.Failure<ClientTaskModel>(DietologistErrors.TaskStatusChanged);
        }
        // Null is the original revision of a newly assigned task, never a wildcard.
        if (task.StatusChangedAtUtc != expectedRevision) {
            return Result.Failure<ClientTaskModel>(DietologistErrors.TaskStatusChanged);
        }

        if (requestedStatus == ClientTaskStatus.Completed) {
            if (command.MealId is { } mealId && !await MatchesMealAsync(task, mealId, cancellationToken)) {
                return Result.Failure<ClientTaskModel>(DietologistErrors.MealDoesNotMatchTask);
            }
            task.Complete(command.MealId is { } id ? new MealId(id) : null);
        } else {
            task.Reopen();
        }

        await notificationWriter.AddAsync(
            DietologistNotificationFactory.CreateClientTaskChanged(task.DietologistUserId, task.ClientUserId, task.Id.Value),
            cancellationToken: cancellationToken);
        return Result.Success(task.ToModel(timeProvider.GetUtcNow().UtcDateTime, accessResult.Value.ShareMeals));
    }

    private async Task<bool> MatchesMealAsync(ClientTask task, Guid mealId, CancellationToken cancellationToken) {
        ClientTaskMealReadModel? meal = await meals.FindAsync(task.ClientUserId, mealId, cancellationToken);
        if (meal is null || !string.Equals(meal.MealType, task.MealType?.ToString(), StringComparison.Ordinal) ||
            (task.RequiresPhoto && !meal.HasPhoto)) {
            return false;
        }
        Result<UserCalendarProfileModel> profile = await calendars.GetCalendarProfileAsync(task.ClientUserId, cancellationToken);
        return profile.IsSuccess &&
            LocalCalendar.TryResolve(profile.Value.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone) &&
            LocalCalendar.DateAt(meal.DateUtc, zone) == task.MealDate;
    }
}
