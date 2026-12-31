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
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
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

        if (!command.HasValidMealRequirement()) {
            return Result.Failure<ClientTaskModel>(Errors.Validation.Invalid(
                nameof(command.MealType), "A meal task requires a valid meal type and a local due date."));
        }
        Result<DietologistInvitation> accessResult = await DietologistAccessPolicy.LockTaskRelationshipAsync(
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
                recommendation.InvitationId != accessResult.Value.Id) {
                return Result.Failure<ClientTaskModel>(DietologistErrors.AccessDenied);
            }
        }

        Result<UserCalendarProfileModel> profile = await calendars.GetCalendarProfileAsync(clientIdResult.Value, cancellationToken);
        TimeZoneInfo? clientZone = profile is { IsSuccess: true } &&
            LocalCalendar.TryResolve(profile.Value.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone) ? zone : null;
        DateTime? dueAtUtc = command.DueAtUtc;
        if (command.DueDate is { } dueDate) {
            if (profile.IsFailure) {
                return Result.Failure<ClientTaskModel>(DietologistErrors.AccessDenied);
            }
            Result<DateTime> deadline = ResolveDeadline(dueDate, clientZone);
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
            invitationId: accessResult.Value.Id,
            recommendationId: recommendation?.Id,
            mealType: command.MealType is null ? null : Enum.Parse<MealType>(command.MealType, ignoreCase: true),
            mealDate: command.MealType is null ? null : command.DueDate,
            requiresPhoto: command.RequiresPhoto);
        await taskRepository.AddAsync(task, cancellationToken);
        await notificationWriter.AddAsync(
            DietologistNotificationFactory.CreateNewClientTask(task.ClientUserId, task.Id.Value),
            cancellationToken: cancellationToken);
        return Result.Success(task.ToModel(timeProvider.GetUtcNow().UtcDateTime, accessResult.Value.ShareMeals, clientZone));
    }

    private static Result<DateTime> ResolveDeadline(DateOnly dueDate, TimeZoneInfo? zone) {
        if (dueDate == DateOnly.MaxValue || zone is null) {
            return Result.Failure<DateTime>(DietologistErrors.InvalidTaskDeadline);
        }

        // Anchor to the following local midnight, including on 23- and 25-hour days.
        DateTime deadline = LocalCalendar.StartOfDayUtc(dueDate.AddDays(1), zone).AddMilliseconds(-1);
        return LocalCalendar.DateAt(deadline, zone) == dueDate
            ? Result.Success(deadline)
            : Result.Failure<DateTime>(DietologistErrors.InvalidTaskDeadline);
    }
}
