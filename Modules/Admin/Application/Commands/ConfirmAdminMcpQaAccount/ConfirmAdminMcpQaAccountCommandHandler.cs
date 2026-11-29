using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpQaAccount;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Commands.CreateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.ConfirmAdminMcpQaAccount;

public sealed class ConfirmAdminMcpQaAccountCommandHandler(IAdminMcpQaAccountRepository accounts, ISender users,
    IAuditLogger audit, IPostCommitActionQueue postCommitActions, TimeProvider clock)
    : ICommandHandler<ConfirmAdminMcpQaAccountCommand, Result<AdminMcpQaAccountModel>> {
    public async Task<Result<AdminMcpQaAccountModel>> Handle(ConfirmAdminMcpQaAccountCommand request, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpQaAccountModel>(actor);
        }

        AdminMcpQaAccount? account = await accounts.FindForConfirmationAsync(actor.Value, request.OperationId, cancellationToken);
        if (account is null) {
            return Result.Failure<AdminMcpQaAccountModel>(AdminMcpOperationErrors.NotFound);
        }
        DateTimeOffset now = clock.GetUtcNow();
        if (!account.IsPending(now)) {
            return Result.Success(account.ToMcpModel(now));
        }

        var user = new UserAdminCreateModel(account.Email, FirstName: "FoodDiary", LastName: "QA", Language: null, Roles: [],
            TemporaryPassword: SecurityTokenGenerator.GenerateUrlSafeToken(18), IsEmailConfirmed: true, RequirePasswordChange: true,
            ActorUserId: actor.Value, CreatedAtUtc: now.UtcDateTime);
        Result<UserAdminReadModel> result = await users.Send(new CreateUserByAdministratorCommand(user), cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<AdminMcpQaAccountModel>(result.Error);
        }

        var userId = new UserId(result.Value.Id);
        account.Apply(userId, now);
        const string action = "admin.mcp.user.qa.create";
        postCommitActions.Enqueue(action, token => {
            token.ThrowIfCancellationRequested();
            audit.Log(action, actor.Value, "User", userId.Value.ToString("D"), $"operationId={account.OperationId:D}");
            return Task.CompletedTask;
        });
        return Result.Success(account.ToMcpModel(now));
    }
}
