using FoodDiary.Modules.Cycles.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Cycles.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Cycles.Application.Internal;
using FoodDiary.Modules.Cycles.Application.Mappings;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Application.Services;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Cycles.Application.Commands.UpdateMenstrualEpisode;

public sealed class UpdateMenstrualEpisodeCommandHandler(
    ICycleWriteRepository cycleRepository,
    ICurrentUserAccessService currentUserAccessService,
    IUserLocalDayReader calendar,
    TimeProvider? timeProvider = null)
    : ICommandHandler<UpdateMenstrualEpisodeCommand, Result<CycleModel>> {
    public async Task<Result<CycleModel>> Handle(UpdateMenstrualEpisodeCommand command, CancellationToken cancellationToken) {
        Result<CycleProfileId> profileIdResult = RequiredIdParser.Parse(
            command.CycleProfileId,
            nameof(command.CycleProfileId),
            "Cycle profile id must not be empty.",
            value => new CycleProfileId(value));
        if (profileIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<CycleModel, CycleProfileId>(profileIdResult);
        }

        Result<MenstrualEpisodeId> episodeIdResult = RequiredIdParser.Parse(
            command.MenstrualEpisodeId,
            nameof(command.MenstrualEpisodeId),
            "Menstrual episode id must not be empty.",
            value => new MenstrualEpisodeId(value));
        if (episodeIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<CycleModel, MenstrualEpisodeId>(episodeIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<CycleModel>(userIdResult);
        }

        DateOnly currentDate = await calendar.GetCurrentDayAsync(userIdResult.Value, cancellationToken);

        CycleProfile? profile = await cycleRepository.GetByIdAsync(
            profileIdResult.Value,
            userIdResult.Value,
            includeDetails: true,
            asTracking: true,
            cancellationToken);
        if (profile is null) {
            return Result.Failure<CycleModel>(CycleErrors.NotFound(command.CycleProfileId));
        }

        if (!profile.MenstrualEpisodes.Any(episode => episode.Id == episodeIdResult.Value)) {
            return Result.Failure<CycleModel>(Errors.Validation.Invalid(
                nameof(command.MenstrualEpisodeId),
                "Menstrual episode was not found for this cycle profile."));
        }

        try {
            profile.UpdateMenstrualEpisode(
                episodeIdResult.Value,
                command.StartDate,
                command.EndDate,
                command.ExcludedFromPredictions);
        } catch (ArgumentException exception) {
            return Result.Failure<CycleModel>(Errors.Validation.Invalid(nameof(command.StartDate), exception.Message));
        } catch (InvalidOperationException exception) {
            return Result.Failure<CycleModel>(Errors.Validation.Invalid(nameof(command.MenstrualEpisodeId), exception.Message));
        }

        await cycleRepository.UpdateAsync(profile, cancellationToken);
        CyclePredictionsModel predictions = CyclePredictionService.CalculatePredictions(profile, currentDate: currentDate, timeProvider: timeProvider);
        CyclePredictionRevisionService.Record(profile, predictions, timeProvider);
        return Result.Success(profile.ToModel(predictions, currentDate));
    }
}
