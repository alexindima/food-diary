using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;

public sealed class CreateClientTaskCommandHandler(
    IClientTaskWriteRepository taskRepository,
    IDietologistInvitationCreationRepository invitationRepository,
    IRecommendationReadRepository recommendations,
    ICurrentUserAccessService userContextService,
    INotificationWriter notificationWriter,
    IUserCalendarProfileReadService calendars,
    TimeProvider timeProvider)
    : ICommandHandler<CreateClientTaskCommand, Result<ClientTaskModel>> {
    public async Task<Result<ClientTaskModel>> Handle(
        CreateClientTaskCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> dietologistIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, userContextService, cancellationToken);
        if (dietologistIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ClientTaskModel>(dietologistIdResult);
        }

        Result<UserId> clientIdResult = DietologistRequiredIdParser.Parse(
            command.ClientUserId,
            nameof(command.ClientUserId),
            "Client user id must not be empty.",
            value => new UserId(value));
        if (clientIdResult.IsFailure) {
            return Result.Failure<ClientTaskModel>(clientIdResult.Error);
        }

        Result<DietologistInvitationId> accessResult = await DietologistAccessPolicy.LockTaskRelationshipAsync(
            invitationRepository, dietologistIdResult.Value, clientIdResult.Value, existingTask: null, cancellationToken);
        if (accessResult.IsFailure) {
            return Result.Failure<ClientTaskModel>(accessResult.Error);
        }

        Recommendation? recommendation = null;
        if (command.RecommendationId is { } recommendationId) {
            recommendation = await recommendations.GetByIdAsync(
                new RecommendationId(recommendationId), asTracking: false, cancellationToken);
            if (recommendation is null || recommendation.ClientUserId != clientIdResult.Value ||
                recommendation.DietologistUserId != dietologistIdResult.Value ||
                recommendation.InvitationId != accessResult.Value) {
                return Result.Failure<ClientTaskModel>(DietologistErrors.AccessDenied);
            }
        }

        DateTime? dueAtUtc = command.DueAtUtc;
        if (command.DueDate is { } dueDate) {
            Result<DateTime> deadline = await ResolveDeadlineAsync(clientIdResult.Value, dueDate, cancellationToken);
            if (deadline.IsFailure) {
                return Result.Failure<ClientTaskModel>(deadline.Error);
            }
            dueAtUtc = deadline.Value;
        }

        var task = ClientTask.Create(
            dietologistIdResult.Value,
            clientIdResult.Value,
            command.Title,
            command.Details,
            dueAtUtc,
            accessResult.Value,
            recommendation?.Id);
        await taskRepository.AddAsync(task, cancellationToken);
        await notificationWriter.AddAsync(
            DietologistNotificationFactory.CreateNewClientTask(task.ClientUserId, task.Id.Value),
            cancellationToken: cancellationToken);
        return Result.Success(task.ToModel(timeProvider.GetUtcNow().UtcDateTime));
    }

    private async Task<Result<DateTime>> ResolveDeadlineAsync(
        UserId clientId, DateOnly dueDate, CancellationToken cancellationToken) {
        Result<UserCalendarProfileModel> profile = await calendars.GetCalendarProfileAsync(clientId, cancellationToken);
        if (profile.IsFailure) {
            return Result.Failure<DateTime>(DietologistErrors.AccessDenied);
        }

        if (dueDate == DateOnly.MaxValue ||
            !LocalCalendar.TryResolve(profile.Value.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return Result.Failure<DateTime>(DietologistErrors.InvalidTaskDeadline);
        }

        // Anchor to the following local midnight, including on 23- and 25-hour days.
        DateTime deadline = LocalCalendar.StartOfDayUtc(dueDate.AddDays(1), zone).AddMilliseconds(-1);
        return LocalCalendar.DateAt(deadline, zone) == dueDate
            ? Result.Success(deadline)
            : Result.Failure<DateTime>(DietologistErrors.InvalidTaskDeadline);
    }
}
