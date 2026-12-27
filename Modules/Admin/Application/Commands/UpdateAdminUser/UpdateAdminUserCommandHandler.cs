using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Application.Internal.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.UpdateAdminUser;

public sealed class UpdateAdminUserCommandHandler(
    ISender userManagementService,
    IAuditLogger auditLogger,
    TimeProvider dateTimeProvider)
    : ICommandHandler<UpdateAdminUserCommand, Result<AdminUserModel>> {
    public async Task<Result<AdminUserModel>> Handle(
        UpdateAdminUserCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            command.UserId,
            Errors.Validation.Invalid(nameof(command.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<AdminUserModel>(userIdResult);
        }

        Result<UserId?> actorUserIdResult = OptionalEntityIdValidator.Parse(
            command.ActorUserId,
            nameof(command.ActorUserId),
            "Actor user id",
            value => new UserId(value));
        if (actorUserIdResult.IsFailure) {
            return Result.Failure<AdminUserModel>(actorUserIdResult.Error);
        }

        Result<UserAdminReadModel> updateResult = await userManagementService.Send(new UpdateUserByAdministratorCommand(Request: new UserAdminUpdateModel(
                    userIdResult.Value,
                    command.IsActive,
                    command.IsEmailConfirmed,
                    command.Roles,
                    command.Language,
                    command.AiInputTokenLimit,
                    command.AiOutputTokenLimit,
                    actorUserIdResult.Value,
                    dateTimeProvider.GetUtcNow().UtcDateTime)), cancellationToken);
        if (updateResult.IsFailure) {
            return Result.Failure<AdminUserModel>(updateResult.Error);
        }

        if (actorUserIdResult.Value is { } actorUserId) {
            auditLogger.Log(
                "admin.user.update",
                actorUserId,
                "User",
                command.UserId.ToString(),
                $"roles={command.Roles?.Count.ToString() ?? "unchanged"} isActive={command.IsActive?.ToString() ?? "unchanged"}");
        }

        return Result.Success(updateResult.Value.ToAdminModel());
    }
}
