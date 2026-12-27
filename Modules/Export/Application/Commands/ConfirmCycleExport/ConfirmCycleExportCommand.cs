using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Commands.ConfirmCycleExport;

public sealed record ConfirmCycleExportCommand(
    Guid? UserId, DateOnly DateFrom, DateOnly DateTo, int? TimeZoneOffsetMinutes,
    string Channel, Guid ChallengeId, string ConfirmationCode)
    : ICommand<Result<FileExportResult>>, IUserRequest {
    public override string ToString() => nameof(ConfirmCycleExportCommand);
}
