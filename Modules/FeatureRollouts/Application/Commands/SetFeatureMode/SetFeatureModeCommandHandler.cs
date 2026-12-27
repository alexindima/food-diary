using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Models;
using FoodDiary.Modules.FeatureRollouts.Application.Services;
using FoodDiary.Modules.FeatureRollouts.Contracts.Errors;
using FoodDiary.Modules.FeatureRollouts.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using System.Text.Json;

namespace FoodDiary.Modules.FeatureRollouts.Application.Commands.SetFeatureMode;

public sealed class SetFeatureModeCommandHandler(
    FeatureCatalog catalog, IFeatureRolloutWriter writer, IAuditEntryWriter audit)
    : ICommandHandler<SetFeatureModeCommand, Result<AdminFeatureModel>> {
    public async Task<Result<AdminFeatureModel>> Handle(SetFeatureModeCommand command, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(command.ActorUserId, Errors.Validation.Invalid("actorUserId", "User id must not be empty."));
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<AdminFeatureModel>(actor);
        }

        if (catalog.Find(command.Key) is not FeatureDefinition definition) {
            return Result.Failure<AdminFeatureModel>(FeatureErrors.UnknownFeature);
        }

        if (!AdminFeatureModel.IsValidMode(command.Mode)) {
            return Result.Failure<AdminFeatureModel>(Errors.Validation.Invalid("mode", "Unknown feature mode."));
        }

        string before = await writer.SetModeAsync(command.Key, command.Mode, cancellationToken);
        if (!string.Equals(before, command.Mode, StringComparison.Ordinal)) {
            await audit.AddAsync(actor.Value, subjectClientUserId: null, "admin.feature.mode.changed",
                "Feature", command.Key, JsonSerializer.Serialize(new { before, after = command.Mode }), cancellationToken);
        }

        return Result.Success(new AdminFeatureModel(definition, command.Mode));
    }
}
