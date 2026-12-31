using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;

public sealed class CancelClientTaskCommandHandler(
    IClientTaskWriteRepository taskRepository,
    IDietologistInvitationCreationRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService,
    INotificationWriter notificationWriter,
    TimeProvider timeProvider,
    IUserCalendarProfileReadService calendars)
    : ICommandHandler<CancelClientTaskCommand, Result<ClientTaskModel>> {
    public async Task<Result<ClientTaskModel>> Handle(
        CancelClientTaskCommand command,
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

        // Read only to identify the relationship. A completion can commit while we wait
        // for its lock, so do not put the initial task in the change tracker.
        ClientTask? observed = await taskRepository.GetByIdAsync(
            taskIdResult.Value, asTracking: false, cancellationToken);
        if (observed is null || observed.DietologistUserId != userIdResult.Value) {
            return Result.Failure<ClientTaskModel>(DietologistErrors.InvitationNotFound);
        }

        Result<DietologistInvitation> accessResult = await DietologistAccessPolicy.LockTaskRelationshipAsync(
            invitationRepository, observed.DietologistUserId, observed.ClientUserId, observed, cancellationToken);
        if (accessResult.IsFailure) {
            return Result.Failure<ClientTaskModel>(accessResult.Error);
        }

        ClientTask? task = await taskRepository.GetByIdAsync(
            taskIdResult.Value, asTracking: true, cancellationToken);
        if (task is null || task.DietologistUserId != userIdResult.Value || task.ClientUserId != observed.ClientUserId ||
            task.InvitationId != accessResult.Value.Id) {
            return Result.Failure<ClientTaskModel>(DietologistErrors.AccessDenied);
        }

        if (task.Status != ClientTaskStatus.Cancelled) {
            // A null revision describes the original open task only, never a reopened one.
            if (task.Status != ClientTaskStatus.Open ||
                task.StatusChangedAtUtc != command.ExpectedStatusChangedAtUtc?.ToUniversalTime()) {
                return Result.Failure<ClientTaskModel>(DietologistErrors.TaskStatusChanged);
            }
            task.Cancel();
            await notificationWriter.AddAsync(
                DietologistNotificationFactory.CreateClientTaskCancelled(task.ClientUserId, task.Id.Value),
                cancellationToken: cancellationToken);
        }
        Result<UserCalendarProfileModel> profile = await calendars.GetCalendarProfileAsync(task.ClientUserId, cancellationToken);
        TimeZoneInfo? clientZone = profile is { IsSuccess: true } ? UserCalendar.ResolveTimeZone(profile.Value.TimeZoneId) : null;
        return Result.Success(task.ToModel(timeProvider.GetUtcNow().UtcDateTime, accessResult.Value.ShareMeals, clientZone));
    }
}
