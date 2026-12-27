using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using System.Text.Json;

namespace FoodDiary.Modules.FeatureRollouts.Application.Commands.SetAdminTester;

public sealed class SetAdminTesterCommandHandler(IFeatureRolloutWriter writer, IAuditEntryWriter audit)
    : ICommandHandler<SetAdminTesterCommand, Result<bool>> {
    public async Task<Result<bool>> Handle(SetAdminTesterCommand command, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(command.ActorUserId, Errors.Validation.Invalid("actorUserId", "User id must not be empty."));
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<bool>(actor);
        }
        Result<UserId> target = UserIdParser.Parse(command.UserId, Errors.Validation.Invalid("userId", "User id must not be empty."));
        if (target.IsFailure) {
            return UserIdParser.ToFailure<bool>(target);
        }

        bool? before = await writer.SetTesterAsync(command.UserId, command.IsTester, cancellationToken);
        if (!before.HasValue) {
            return Result.Failure<bool>(UserErrors.NotFound(target.Value));
        }

        if (before.Value != command.IsTester) {
            await audit.AddAsync(actor.Value, command.UserId, "admin.tester.changed",
                "User", command.UserId.ToString(), JsonSerializer.Serialize(new { before = before.Value, after = command.IsTester }),
                cancellationToken);
        }

        return Result.Success(command.IsTester);
    }
}
